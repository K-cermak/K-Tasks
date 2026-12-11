"""The REST API for scripts (SPEC 13): reads the stored rows and writes by building ops for merge.push.

Like every other write, it goes through the merge service, with the token's ID as the device ID.
Values are keyed by property name and options by option name, compared as the app compares names
(SPEC 4.9); a missing option is created with the ID and colour any device would give it.
"""

import unicodedata
import uuid
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.errors import ConflictError, InvalidInputError, NotFoundError
from app.models import Dataset, Item, Option, Property, User
from app.schemas.richtext import RichDoc, from_plain_text, plain_text
from app.schemas.sync import MAX_OPS_PER_PUSH, Op, PushRequest
from app.schemas.tasks_api import (
    ApiDataset,
    ApiItem,
    ApiItemCreate,
    ApiItemList,
    ApiItemPatch,
    ApiOption,
    ApiProperty,
)
from app.services import clock, merge, storage
from app.services.merge import values as v
from app.services.merge.names import fold, option_color, option_id
from app.services.positions import key_between

OPTION_TYPES = frozenset({"select", "status", "multi"})


def _search_fold(text: str) -> str:
    """Case and diacritics folding, as the app's search does."""
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def _by_position[T: Property | Option | Item](rows: list[T]) -> list[T]:
    return sorted(rows, key=lambda r: (r.position, r.id))


@dataclass
class _Schema:
    """A dataset's properties and options, by ID and by folded name."""

    dataset: Dataset
    properties: list[Property]
    options: dict[str, list[Option]]
    by_name: dict[str, Property] = field(default_factory=dict[str, Property])
    option_by_id: dict[str, Option] = field(default_factory=dict[str, Option])

    def __post_init__(self) -> None:
        self.by_name = {fold(p.name): p for p in self.properties}
        self.option_by_id = {o.id: o for opts in self.options.values() for o in opts}

    def prop(self, prop_id: str | None) -> Property | None:
        return next((p for p in self.properties if p.id == prop_id), None)

    @property
    def due(self) -> Property | None:
        due = self.prop(self.dataset.due_property_id)
        return due if due is not None and due.type == "date" else None

    def is_done(self, values: dict[str, Any]) -> bool:
        done = self.prop(self.dataset.done_property_id)
        if done is None:
            return False
        value = values.get(done.id)
        if done.type == "checkbox":
            return value is True
        option = self.option_by_id.get(value) if isinstance(value, str) else None
        return option is not None and option.group == "done"


def _live_dataset(db: Session, user: User, dataset_id: str) -> Dataset:
    dataset = db.get(Dataset, (user.id, dataset_id))
    if dataset is None or dataset.deleted or dataset.kind != "dataset":
        raise NotFoundError()
    return dataset


def _schema(db: Session, user: User, dataset: Dataset) -> _Schema:
    properties = _by_position(
        list(
            db.scalars(
                select(Property).where(
                    Property.user_id == user.id,
                    Property.dataset_id == dataset.id,
                    Property.deleted.is_(False),
                )
            )
        )
    )
    options: dict[str, list[Option]] = {p.id: [] for p in properties}
    if properties:
        rows = db.scalars(
            select(Option).where(
                Option.user_id == user.id,
                Option.property_id.in_([p.id for p in properties]),
                Option.deleted.is_(False),
            )
        )
        for option in rows:
            options[option.property_id].append(option)
    return _Schema(dataset, properties, {k: _by_position(o) for k, o in options.items()})


def _dataset_view(schema: _Schema) -> ApiDataset:
    dataset = schema.dataset
    roles = {dataset.done_property_id: "done", dataset.due_property_id: "due"}
    return ApiDataset(
        id=dataset.id,
        name=dataset.name,
        icon=dataset.icon,
        color=dataset.color,
        archived=dataset.archived,
        trashed=dataset.trashed_at is not None,
        properties=[
            ApiProperty(
                id=p.id,
                name=p.name,
                type=p.type,
                role=roles.get(p.id),
                options=[
                    ApiOption(id=o.id, name=o.name, color=o.color, group=o.group)
                    for o in schema.options[p.id]
                ],
            )
            for p in schema.properties
        ],
    )


def list_datasets(db: Session, user: User) -> list[ApiDataset]:
    datasets = db.scalars(
        select(Dataset).where(
            Dataset.user_id == user.id, Dataset.deleted.is_(False), Dataset.kind == "dataset"
        )
    )
    ordered = sorted(datasets, key=lambda d: (d.position, d.id))
    return [_dataset_view(_schema(db, user, d)) for d in ordered]


def _readable(schema: _Schema, prop: Property, value: Any) -> Any:
    if prop.type in {"select", "status"}:
        option = schema.option_by_id.get(value) if isinstance(value, str) else None
        return option.name if option else None
    if prop.type == "multi":
        ids = cast(list[str], value) if isinstance(value, list) else []
        return [schema.option_by_id[i].name for i in ids if i in schema.option_by_id]
    return value


def _item_view(schema: _Schema, item: Item) -> ApiItem:
    values: dict[str, Any] = {}
    for prop in schema.properties:
        raw = item.values.get(prop.id)
        if raw is not None:
            values[prop.name] = _readable(schema, prop, raw)
    due = schema.due
    due_value = cast(dict[str, Any], item.values.get(due.id)) if due else None
    return ApiItem(
        id=item.id,
        dataset_id=item.dataset_id,
        parent_id=item.parent_id,
        title=item.title,
        starred=item.starred,
        done=schema.is_done(item.values),
        due=due_value.get("start") if isinstance(due_value, dict) else None,
        values=values,
        notes=plain_text(RichDoc.model_validate(item.body)),
        trashed=item.trashed_at is not None,
        created_at=item.created_at,
        updated_at=item.updated_at,
        completed_at=item.completed_at,
    )


def list_items(
    db: Session,
    user: User,
    dataset_id: str,
    *,
    done: bool | None,
    starred: bool | None,
    q: str | None,
    due_before: str | None,
    due_after: str | None,
    parent: str | None,
    limit: int,
    offset: int,
) -> ApiItemList:
    schema = _schema(db, user, _live_dataset(db, user, dataset_id))
    items = db.scalars(
        select(Item).where(
            Item.user_id == user.id,
            Item.dataset_id == dataset_id,
            Item.deleted.is_(False),
            Item.trashed_at.is_(None),
            Item.parent_id == parent if parent else Item.parent_id.is_(None),
        )
    )
    views = [_item_view(schema, item) for item in _by_position(list(items))]
    if done is not None:
        views = [i for i in views if i.done == done]
    if starred is not None:
        views = [i for i in views if i.starred == starred]
    if due_before or due_after:
        views = [
            i
            for i in views
            if i.due
            and (not due_before or i.due[:10] <= due_before[:10])
            and (not due_after or i.due[:10] >= due_after[:10])
        ]
    if q:
        terms = _search_fold(q).split()
        views = [i for i in views if all(t in _search_fold(f"{i.title}\n{i.notes}") for t in terms)]
    return ApiItemList(items=views[offset : offset + limit], total=len(views))


def _live_item(db: Session, user: User, item_id: str) -> Item:
    item = db.get(Item, (user.id, item_id))
    if item is None or item.deleted:
        raise NotFoundError()
    dataset = db.get(Dataset, (user.id, item.dataset_id))
    if dataset is None or dataset.deleted:
        raise NotFoundError()
    return item


def get_item(db: Session, user: User, item_id: str) -> ApiItem:
    item = _live_item(db, user, item_id)
    return _item_view(_schema(db, user, _live_dataset(db, user, item.dataset_id)), item)


# Writing


def _op(entity: str, row_id: str, fields: dict[str, Any], base_seq: int, now: int) -> Op:
    return Op(
        op_id=str(uuid.uuid4()),
        entity=entity,
        id=row_id,
        kind="upsert",
        fields=fields,
        base_seq=base_seq,
        edited_at=now,
    )


def _push(db: Session, user: User, device_id: str, ops: list[Op]) -> None:
    for start in range(0, len(ops), MAX_OPS_PER_PUSH):
        response = merge.push(
            db, user, PushRequest(device_id=device_id, ops=ops[start : start + MAX_OPS_PER_PUSH])
        )
        refused = next((r for r in response.results if r.status != "applied"), None)
        if refused is not None:
            raise InvalidInputError(refused.error or refused.status, "The change could not be saved")


def _invalid(name: str) -> InvalidInputError:
    return InvalidInputError("invalid_value", f"The value of {name!r} does not fit the property")


class _Writer:
    """Turns values by name into item fields, with the ops for options that do not exist yet."""

    def __init__(self, schema: _Schema, now: int) -> None:
        self.schema = schema
        self.now = now
        self.option_ops: list[Op] = []

    def _option(self, prop: Property, name: Any) -> str:
        if not isinstance(name, str) or not name.strip():
            raise _invalid(prop.name)
        options = self.schema.options[prop.id]
        found = next((o for o in options if fold(o.name) == fold(name)), None)
        if found is not None:
            return found.id
        created_id = option_id(prop.id, name)
        last = options[-1].position if options else None
        fields = {
            "property_id": prop.id,
            "name": name.strip(),
            "color": option_color(name),
            "position": key_between(last, None),
        }
        self.option_ops.append(_op("option", created_id, fields, 0, self.now))
        group = "todo" if prop.type == "status" else None
        created = Option(
            id=created_id, property_id=prop.id, name=name.strip(), position=fields["position"], group=group
        )
        options.append(created)
        self.schema.option_by_id[created_id] = created
        return created_id

    def value(self, prop: Property, raw: Any) -> Any:
        """The value as stored, checked the way the merge service will check it."""
        if raw is None:
            return None
        if prop.type in v.READ_ONLY:
            raise InvalidInputError("read_only_property", f"{prop.name!r} cannot be written")
        if prop.type in {"select", "status"}:
            value: Any = self._option(prop, raw)
        elif prop.type == "multi":
            names = cast(list[Any], raw) if isinstance(raw, list) else [raw]
            value = list(dict.fromkeys(self._option(prop, n) for n in names))
        elif prop.type == "date" and isinstance(raw, str):
            value = {"start": raw}
        else:
            value = raw
        known = cast(dict[str, v.OptionInfo], dict.fromkeys(o.id for o in self.schema.options[prop.id]))
        if not v.fits(prop.type, value) or v.normalize(prop.type, prop.config, value, known) is v.DROP:
            raise _invalid(prop.name)
        return value

    def fields(self, values: dict[str, Any] | None, due: str | None, set_due: bool) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for name, raw in (values or {}).items():
            prop = self.schema.by_name.get(fold(name))
            if prop is None:
                raise InvalidInputError("unknown_property", f"The dataset has no property {name!r}")
            result[prop.id] = self.value(prop, raw)
        if set_due:
            prop = self.schema.due
            if prop is None:
                raise InvalidInputError("no_due_property", "The dataset has no due date property")
            result[prop.id] = self.value(prop, due)
        return result


def _derived(schema: _Schema, item: Item | None, written: dict[str, Any], now: int) -> dict[str, Any]:
    """What the app writes along with values (SPEC 4.1, 10): when the item became done, and the
    dataset's default reminders when it first gets a due date."""
    before = item.values if item else {}
    after = {**before, **written}
    extra: dict[str, Any] = {}
    was, now_done = schema.is_done(before), schema.is_done(after)
    if was != now_done:
        extra["completed_at"] = now if now_done else None
    due = schema.due
    if (
        due is not None
        and not before.get(due.id)
        and after.get(due.id)
        and not (item.reminders if item else [])
        and schema.dataset.default_reminders
    ):
        extra["reminders"] = schema.dataset.default_reminders
    return extra


def create_item(db: Session, user: User, device_id: str, dataset_id: str, body: ApiItemCreate) -> ApiItem:
    # Only here: sync accepts changes over the quota, as they may have been made offline.
    if storage.status(db, user).full:
        raise ConflictError("storage_full", "Your storage is full. Delete items or files to make room.")
    schema = _schema(db, user, _live_dataset(db, user, dataset_id))
    now = clock.now_ms()
    writer = _Writer(schema, now)
    written = writer.fields(body.values, body.due, body.due is not None)
    last = db.scalar(
        select(func.max(Item.position)).where(
            Item.user_id == user.id,
            Item.dataset_id == dataset_id,
            Item.deleted.is_(False),
            Item.parent_id == body.parent if body.parent else Item.parent_id.is_(None),
        )
    )
    item_id = str(uuid.uuid4())
    fields: dict[str, Any] = {
        "dataset_id": dataset_id,
        "title": body.title,
        "starred": body.starred,
        "body": from_plain_text(body.notes or "").model_dump(exclude_none=True),
        "parent_id": body.parent,
        "position": key_between(last, None),
        "created_at": now,
        **_derived(schema, None, {k: x for k, x in written.items() if x is not None}, now),
        **{f"value:{k}": x for k, x in written.items()},
    }
    _push(db, user, device_id, [*writer.option_ops, _op("item", item_id, fields, 0, now)])
    return get_item(db, user, item_id)


def update_item(db: Session, user: User, device_id: str, item_id: str, body: ApiItemPatch) -> ApiItem:
    item = _live_item(db, user, item_id)
    schema = _schema(db, user, _live_dataset(db, user, item.dataset_id))
    now = clock.now_ms()
    writer = _Writer(schema, now)
    written = writer.fields(body.values, body.due, "due" in body.model_fields_set)
    fields: dict[str, Any] = {
        k: x for k, x in body.model_dump(include={"title", "starred"}, exclude_none=True).items()
    }
    if body.notes is not None:
        fields["body"] = from_plain_text(body.notes).model_dump(exclude_none=True)
    fields.update(_derived(schema, item, written, now))
    fields.update({f"value:{k}": x for k, x in written.items()})
    if fields:
        # Based on what the server holds now, so the change is never treated as concurrent.
        _push(db, user, device_id, [*writer.option_ops, _op("item", item_id, fields, item.seq, now)])
    return get_item(db, user, item_id)


def trash_item(db: Session, user: User, device_id: str, item_id: str) -> ApiItem:
    item = _live_item(db, user, item_id)
    if item.trashed_at is None:
        now = clock.now_ms()
        _push(db, user, device_id, [_op("item", item_id, {"trashed_at": now}, item.seq, now)])
    return get_item(db, user, item_id)
