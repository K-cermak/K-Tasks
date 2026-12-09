"""Items and attachments: values, multi-select changes, moves and conflict copies (SPEC 5.2-5.5)."""

import uuid
from dataclasses import dataclass, field
from typing import Any, cast

from sqlalchemy import func, inspect, select

from app.models import Attachment, Blob, Dataset, Item, Option, Property
from app.models.sync import Synced
from app.schemas.richtext import MAX_CONTENT_CHARS
from app.schemas.sync import AttachmentFields, ItemFields, Op
from app.services.merge import values as v
from app.services.merge.catalog import Catalog, OptionPlan
from app.services.merge.core import (
    SERVER_DEVICE,
    VALUE_PREFIX,
    Conflicts,
    OpGoneError,
    OpRejectedError,
    check_uuid,
    json_size,
    require,
    validate,
)
from app.services.merge.names import fold
from app.services.positions import key_between

MAX_ITEMS_PER_DATASET = 20_000
MAX_ATTACHMENTS = 100
# Changes to these do not count as editing the item (SPEC 4.1).
NOT_EDITS = frozenset({"position", "trashed_at", "conflict_of"})


def _columns(row: Synced) -> dict[str, Any]:
    return {c.key: getattr(row, c.key) for c in inspect(row).mapper.column_attrs}


@dataclass
class Snapshot:
    item: dict[str, Any]
    attachments: list[dict[str, Any]] = field(default_factory=list[dict[str, Any]])


def _change(raw: Any) -> tuple[list[str], list[str]] | None:
    """A multi-select change `{"add": [...], "remove": [...]}`, or None for any other value."""
    if not isinstance(raw, dict):
        return None
    change = cast(dict[str, Any], raw)
    if set(change) - {"add", "remove"}:
        return None
    lists: list[list[str]] = []
    for key in ("add", "remove"):
        part: Any = change.get(key, [])
        if not isinstance(part, list):
            raise OpRejectedError("invalid_field")
        ids = cast(list[Any], part)
        if len(ids) > v.MAX_MULTI or not all(isinstance(i, str) for i in ids):
            raise OpRejectedError("invalid_field")
        lists.append(cast(list[str], ids))
    return lists[0], lists[1]


class Items(Catalog):
    snapshots: dict[str, Snapshot]
    conflicts: Conflicts

    def is_done(self, item: Item, dataset: Dataset) -> bool:
        prop = self.get(Property, dataset.done_property_id) if dataset.done_property_id else None
        if prop is None or prop.deleted:
            return False
        value = item.values.get(prop.id)
        if prop.type == "checkbox":
            return value is True
        option = self.get(Option, value) if isinstance(value, str) else None
        return option is not None and not option.deleted and option.group == "done"

    def snapshot(self, item: Item) -> None:
        """An item as it was before this batch first touched it, for a conflict copy (SPEC 5.4)."""
        if item.id in self.snapshots:
            return
        self.snapshots[item.id] = Snapshot(
            item=_columns(item),
            attachments=[_columns(a) for a in self.rows(Attachment, Attachment.item_id == item.id)],
        )

    # Items

    def _item(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Item, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.purge_item(self.live(Item, op.id))
            return
        plain = {k: val for k, val in op.fields.items() if not k.startswith(VALUE_PREFIX)}
        written = {k[len(VALUE_PREFIX) :]: val for k, val in op.fields.items() if k.startswith(VALUE_PREFIX)}
        for prop_id in written:
            check_uuid(prop_id)
        _, values = validate(ItemFields, plain)
        if "body" in values and json_size(values["body"]) > MAX_CONTENT_CHARS:
            raise OpRejectedError("too_large")
        if row is None:
            check_uuid(op.id)
            require(values, "dataset_id", "position")
            dataset = self._target_dataset(values["dataset_id"])
            count = self.db.scalar(
                select(func.count())
                .select_from(Item)
                .where(Item.user_id == self.user.id, Item.dataset_id == dataset.id, Item.deleted.is_(False))
            )
            if (count or 0) >= MAX_ITEMS_PER_DATASET:
                raise OpRejectedError("too_large")
            self._check_parent(op.id, dataset.id, values.get("parent_id"), new=True)
            data = {**ItemFields().model_dump(), **values}
            data["created_at"] = min(data["created_at"] or at, self.now)
            row = Item(user_id=self.user.id, id=op.id, deleted=False, values={}, updated_at=at, **data)
            self.stamp_new(row, set(data) - {"created_at", "conflict_of"}, at, self.device)
            self.db.add(row)
            self._write_values(row, written, op, conflicts, at)
            return
        if row.deleted:
            raise OpGoneError
        old_dataset = row.dataset_id
        dataset_id = values.get("dataset_id", old_dataset)
        if dataset_id != old_dataset:
            self._target_dataset(dataset_id)
        # A subtask moved on its own becomes a top-level item; only a parent sent with it is checked.
        if "parent_id" in values:
            self._check_parent(row.id, dataset_id, values["parent_id"], new=False)
        self.snapshot(row)
        content = {"title", "body"}
        applied = self.merge(row, values, op, content, conflicts)
        if "dataset_id" in applied:
            self.move_item(row, old_dataset, at, keep_parent="parent_id" in applied)
        applied |= self._write_values(row, written, op, conflicts, at)
        if applied - NOT_EDITS:
            row.updated_at = max(row.updated_at, at)

    def _target_dataset(self, dataset_id: str) -> Dataset:
        dataset = self.get(Dataset, dataset_id)
        if dataset is None:
            raise OpRejectedError("invalid_parent")
        if dataset.deleted:
            raise OpGoneError
        if dataset.kind != "dataset":
            raise OpRejectedError("invalid_parent")
        return dataset

    def _check_parent(self, item_id: str, dataset_id: str, parent_id: str | None, *, new: bool) -> None:
        """One level of subtasks, within one dataset (SPEC 4.1)."""
        if parent_id is None:
            return
        parent = self.get(Item, parent_id)
        if parent is not None and parent.deleted:
            raise OpGoneError
        if (
            parent is None
            or parent.id == item_id
            or parent.parent_id is not None
            or parent.dataset_id != dataset_id
            or (not new and self.rows(Item, Item.parent_id == item_id))
        ):
            raise OpRejectedError("invalid_parent")

    def _write_values(
        self, item: Item, written: dict[str, Any], op: Op, conflicts: Conflicts, at: int
    ) -> set[str]:
        """Checks, coerces and merges the values an op sets (SPEC 5.2). Returns the applied names."""
        if not written:
            return set()
        yes = self.yes()
        plain: dict[str, Any] = {}
        content: set[str] = set()
        direct: dict[str, Any] = {}
        for prop_id, raw in written.items():
            prop = self.get(Property, prop_id)
            if prop is None or prop.deleted or prop.dataset_id != item.dataset_id or prop.type in v.READ_ONLY:
                continue
            name = f"{VALUE_PREFIX}{prop_id}"
            plan = OptionPlan(self, prop)
            change = _change(raw)
            if raw is None:
                value: Any = None
            elif change is not None and prop.type == "multi":
                add, remove = change
                current = item.values.get(prop_id, [])
                kept = [i for i in current if i not in remove]
                value = v.normalize(
                    "multi", prop.config, kept + [i for i in add if i not in kept], plan.options
                )
                value = None if value is v.DROP else value
                # Set changes merge by applying them, never by last write wins (SPEC 5.2).
                direct[name] = value
                continue
            else:
                value = v.coerce(
                    prop.type, prop.config, change[0] if change else raw, plan, yes, self._retired(prop)
                )
                if value is v.DROP:
                    continue
            plan.create(at, self.device)
            if prop.type == "multi":
                direct[name] = value
            else:
                plain[name] = value
                if prop.type == "text":
                    content.add(name)
        if plain:
            self.snapshot(item)
        applied = self.merge(item, plain, op, content, conflicts)
        return applied | self.set_fields(item, direct, at, self.device)

    def _retired(self, prop: Property) -> frozenset[str]:
        """The IDs of every option the property has had, for values written to it as text."""
        if prop.type not in v.TEXTUAL:
            return frozenset()
        rows = self.db.scalars(
            select(Option.id).where(Option.user_id == self.user.id, Option.property_id == prop.id)
        )
        return frozenset(rows)

    def move_item(self, item: Item, old_dataset_id: str, at: int, *, keep_parent: bool) -> None:
        """Maps the values of an item and its subtasks into the new dataset (SPEC 5.5)."""
        target = self.live(Dataset, item.dataset_id)
        mapper = _ValueMapper(self, old_dataset_id, target.id)
        changes = mapper.mapped(item)
        if item.parent_id is not None and not keep_parent:
            changes["parent_id"] = None
        moved = [(item, changes)]
        moved += [
            (sub, {"dataset_id": target.id, **mapper.mapped(sub)})
            for sub in self.rows(Item, Item.parent_id == item.id)
        ]
        for row, row_changes in moved:
            self.set_fields(row, row_changes, at, self.device)
        # The options first: whether an item is done can depend on a status option just created.
        mapper.create(at)
        for row, _ in moved:
            if row.completed_at is not None and not self.is_done(row, target):
                self.set_fields(row, {"completed_at": None}, at, self.device)

    def purge_item(self, item: Item) -> None:
        for sub in self.rows(Item, Item.parent_id == item.id):
            self.purge_item(sub)
        for attachment in self.rows(Attachment, Attachment.item_id == item.id):
            self.tombstone(attachment)
        self.tombstone(item)

    # Attachments

    def _attachment(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Attachment, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.tombstone(self.live(Attachment, op.id))
            return
        _, values = validate(AttachmentFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "item_id", "blob_hash", "kind", "mime", "size", "position")
            item = self.live(Item, values["item_id"])
            if self.get(Blob, values["blob_hash"]) is None:
                raise OpRejectedError("blob_missing")
            if len(self.rows(Attachment, Attachment.item_id == item.id)) >= MAX_ATTACHMENTS:
                raise OpRejectedError("too_large")
            data = {**AttachmentFields().model_dump(), **values}
            row = Attachment(user_id=self.user.id, id=op.id, deleted=False, **data)
            self.stamp_new(row, set(data) - {"item_id", "blob_hash"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        for name in ("item_id", "blob_hash"):
            if values.get(name, getattr(row, name)) != getattr(row, name):
                raise OpRejectedError("immutable_field")
        self.merge(row, values, op, set(), conflicts)

    # Conflict copies

    def copy_conflicts(self) -> None:
        """One copy per item that lost a content value in this batch (SPEC 5.4)."""
        for item_id in sorted(self.conflicts.touched):
            original = self.get(Item, item_id)
            snapshot = self.snapshots.get(item_id)
            if original is None or original.deleted or snapshot is None:
                continue
            self._copy(original, snapshot, self.conflicts.lost.get(item_id, {}))

    def _position_after(self, item: Item) -> str:
        following = self.db.scalar(
            select(func.min(Item.position)).where(
                Item.user_id == self.user.id,
                Item.deleted.is_(False),
                Item.dataset_id == item.dataset_id,
                Item.parent_id.is_(None) if item.parent_id is None else Item.parent_id == item.parent_id,
                Item.position > item.position,
            )
        )
        return key_between(item.position, following)

    def _copy(self, original: Item, snapshot: Snapshot, lost: dict[str, Any]) -> None:
        data = dict(snapshot.item)
        values = dict(data["values"])
        for name, value in lost.items():
            if name.startswith(VALUE_PREFIX):
                values[name[len(VALUE_PREFIX) :]] = value
            else:
                data[name] = value
        copy = Item(
            user_id=self.user.id,
            id=str(uuid.uuid4()),
            dataset_id=original.dataset_id,
            parent_id=original.parent_id,
            title=data["title"],
            body=data["body"],
            starred=False,
            values=values,
            completed_at=data["completed_at"],
            reminders=data["reminders"],
            position=self._position_after(original),
            trashed_at=data["trashed_at"],
            conflict_of=original.id,
            created_at=self.now,
            updated_at=self.now,
            deleted=False,
        )
        names = {*(set(ItemFields.model_fields) - {"created_at"}), *(f"{VALUE_PREFIX}{k}" for k in values)}
        self.stamp_new(copy, names, self.now, SERVER_DEVICE)
        self.db.add(copy)
        # The models have no relationships, so the unit of work cannot order these inserts itself.
        self.db.flush()
        for attachment in snapshot.attachments:
            fields = {k: attachment[k] for k in AttachmentFields.model_fields}
            fields["item_id"] = copy.id
            row = Attachment(user_id=self.user.id, id=str(uuid.uuid4()), deleted=False, **fields)
            self.stamp_new(row, set(fields) - {"item_id", "blob_hash"}, self.now, SERVER_DEVICE)
            self.db.add(row)


class _ValueMapper:
    """Values of one dataset as values of another: same name and type, options by name (SPEC 5.5)."""

    def __init__(self, batch: Items, source_id: str, target_id: str) -> None:
        self.batch = batch
        self.source = {p.id: p for p in batch.rows(Property, Property.dataset_id == source_id)}
        targets = batch.rows(Property, Property.dataset_id == target_id)
        self.target = {
            (fold(p.name), p.type): p for p in sorted(targets, key=lambda p: (p.position, p.id))[::-1]
        }
        self.plans: dict[str, OptionPlan] = {}

    def _plan(self, prop: Property) -> OptionPlan:
        if prop.id not in self.plans:
            self.plans[prop.id] = OptionPlan(self.batch, prop)
        return self.plans[prop.id]

    def mapped(self, item: Item) -> dict[str, Any]:
        """The changes that turn the item's values into values of the target dataset."""
        changes: dict[str, Any] = {f"{VALUE_PREFIX}{pid}": None for pid in item.values}
        for pid, value in item.values.items():
            source = self.source.get(pid)
            target = self.target.get((fold(source.name), source.type)) if source else None
            if source is None or target is None:
                continue
            mapped = self._map(source, target, value)
            if mapped is not None:
                changes[f"{VALUE_PREFIX}{target.id}"] = mapped
        return changes

    def _map(self, source: Property, target: Property, value: Any) -> Any:
        if source.type not in v.OPTION_TYPES:
            return value
        source_plan = OptionPlan(self.batch, source)
        plan = self._plan(target)
        ids = cast(list[str], value) if isinstance(value, list) else [value]
        mapped: list[str] = []
        for option_id in ids:
            option = source_plan.rows.get(option_id)
            if option is None:
                continue
            # A done item stays done: a created status option keeps its group and colour.
            keep = source.type == "status"
            mapped.append(
                plan.option_for(option.name, option.group if keep else None, option.color if keep else None)
            )
        if source.type == "multi":
            return mapped or None
        return mapped[0] if mapped else None

    def create(self, at: int) -> None:
        for plan in self.plans.values():
            plan.create(at, self.batch.device)
