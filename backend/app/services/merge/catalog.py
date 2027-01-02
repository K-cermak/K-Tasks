"""Datasets, properties and options, with the derived changes they cause (SPEC 4.4, 5.5)."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import func, select

from app.i18n import message_locale, t
from app.models import Block, Dataset, Item, Option, Property
from app.schemas.sync import DatasetFields, Op, OptionFields, PropertyFields
from app.schemas.views import Color
from app.services.merge import values as v
from app.services.merge.core import (
    Conflicts,
    Core,
    OpGoneError,
    OpRejectedError,
    check_uuid,
    require,
    validate,
)
from app.services.merge.names import deduplicated, fold, option_color, option_id
from app.services.positions import key_between

MAX_DATASETS = 500
MAX_PROPERTIES = 100
MAX_OPTIONS = 500
ROLE_TYPES = {"done_property_id": {"checkbox", "status"}, "due_property_id": {"date"}}


class _Config(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class NumberConfig(_Config):
    format: Literal["number", "percent", "currency"] = "number"
    decimals: Annotated[int, Field(ge=0, le=6)] | None = None
    currency: Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")] = "EUR"
    unit: Annotated[str, StringConstraints(max_length=10)] = ""
    grouping: bool = True
    display: Literal["number", "bar", "ring"] = "number"
    max: Annotated[int | float, Field(gt=0, le=1_000_000_000_000_000)] = 100
    show_number: bool = True
    color: Color | Literal["green_red", "red_green"] = "graphite"


class DateConfig(_Config):
    range: bool = False


def property_config(prop_type: str, raw: dict[str, Any]) -> dict[str, Any]:
    """The full config of a type with its defaults filled in (SPEC 4.3)."""
    schema: type[_Config] | None = {"number": NumberConfig, "date": DateConfig}.get(prop_type)
    if schema is None:
        if raw:
            raise OpRejectedError("invalid_field")
        return {}
    try:
        return schema.model_validate(raw).model_dump()
    except ValidationError:
        raise OpRejectedError("invalid_field") from None


class OptionPlan:
    """The options of one property as values are converted into it, creating missing ones by name
    with deterministic IDs and colours (SPEC 5.5). Rows are written by create(), in name order."""

    def __init__(self, batch: Catalog, prop: Property) -> None:
        self.batch = batch
        self.prop = prop
        self.rows = {o.id: o for o in batch.rows(Option, Option.property_id == prop.id)}
        self.options = {o.id: _info(o) for o in self.rows.values()}
        self._by_name = {fold(o.name): o.id for o in sorted(self.rows.values(), key=_order)}
        self._new: dict[str, tuple[str, str | None, str]] = {}

    def option_for(self, name: str, group: str | None, color: str | None = None) -> str:
        key = fold(name)
        if key in self._by_name:
            return self._by_name[key]
        new_id = option_id(self.prop.id, name)
        existing = self.rows.get(new_id)
        if existing is not None:
            # A live option with the deterministic ID was renamed since; it still is that option.
            self._by_name[key] = new_id
            return new_id
        trimmed = name.strip()[:100]
        self._by_name[key] = new_id
        self._new[new_id] = (trimmed, group, color or option_color(trimmed))
        self.options[new_id] = v.OptionInfo(new_id, trimmed, "", group, color or option_color(trimmed))
        return new_id

    def create(self, at: int, device: str) -> None:
        last = max((o.position for o in self.rows.values()), default=None)
        for new_id, (name, group, color) in sorted(self._new.items(), key=lambda e: fold(e[1][0])):
            last = key_between(last, None)
            fields = {"name": name, "color": color, "group": group, "position": last}
            row = self.batch.get(Option, new_id)
            if row is None:
                row = Option(user_id=self.batch.user.id, id=new_id, property_id=self.prop.id, deleted=False)
                for name_, value in fields.items():
                    setattr(row, name_, value)
                self.batch.stamp_new(row, set(fields), at, device)
                self.batch.db.add(row)
            else:
                # The tombstone of an earlier conversion comes back: the ID is derived from the name.
                row.deleted = False
                row.property_id = self.prop.id
                for name_, value in fields.items():
                    setattr(row, name_, value)
                self.batch.stamp(row, {*fields, "deleted"}, at, device)
            self.rows[new_id] = row
        self._new.clear()


def _order(option: Option) -> tuple[str, str]:
    return (option.position, option.id)


def _info(option: Option) -> v.OptionInfo:
    return v.OptionInfo(option.id, option.name, option.position, option.group, option.color)


class Catalog(Core):
    def yes(self) -> str:
        return t(message_locale(self.user), "conversion.yes")

    def dataset_of(self, prop: Property) -> Dataset:
        return self.live(Dataset, prop.dataset_id)

    # Datasets

    def _dataset(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Dataset, op.id)
        if op.kind == "purge":
            self.purge_dataset(self.live(Dataset, op.id), min(op.edited_at, self.now))
            return
        _, values = validate(DatasetFields, op.fields)
        at = min(op.edited_at, self.now)
        if row is None:
            check_uuid(op.id)
            require(values, "position")
            count = self.db.scalar(
                select(func.count())
                .select_from(Dataset)
                .where(Dataset.user_id == self.user.id, Dataset.deleted.is_(False))
            )
            if (count or 0) >= MAX_DATASETS:
                raise OpRejectedError("too_large")
            data = {**DatasetFields().model_dump(), **values}
            self._check_roles(op.id, data)
            data["created_at"] = min(data["created_at"] or at, self.now)
            row = Dataset(user_id=self.user.id, id=op.id, deleted=False, updated_at=at, **data)
            self.stamp_new(row, set(data) - {"created_at"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        if "kind" in values and values["kind"] != row.kind:
            raise OpRejectedError("immutable_field")
        self._check_roles(row.id, values)
        applied = self.merge(row, values, op, set(), conflicts)
        if applied - {"position"}:
            row.updated_at = max(row.updated_at, at)

    def _check_roles(self, dataset_id: str, values: dict[str, Any]) -> None:
        for role, types in ROLE_TYPES.items():
            prop_id = values.get(role)
            if prop_id is None:
                continue
            prop = self.get(Property, prop_id)
            if prop is None or prop.deleted or prop.dataset_id != dataset_id or prop.type not in types:
                raise OpRejectedError("invalid_role")

    # Properties

    def _property(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Property, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.purge_property(self.live(Property, op.id), at)
            return
        _, values = validate(PropertyFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "dataset_id", "type", "position")
            dataset = self.live(Dataset, values["dataset_id"])
            siblings = self.rows(Property, Property.dataset_id == dataset.id)
            if len(siblings) >= MAX_PROPERTIES:
                raise OpRejectedError("too_large")
            data = {**PropertyFields().model_dump(), **values}
            data["config"] = property_config(data["type"], data["config"])
            data["name"] = deduplicated(data["name"], {fold(p.name) for p in siblings}, 100)
            row = Property(user_id=self.user.id, id=op.id, deleted=False, **data)
            self.stamp_new(row, set(data) - {"dataset_id"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        if values.get("dataset_id", row.dataset_id) != row.dataset_id:
            raise OpRejectedError("immutable_field")
        old_type = row.type
        new_type = values.get("type", old_type)
        if new_type != old_type and "config" not in values:
            values["config"] = property_config(new_type, {})
        if "config" in values:
            values["config"] = property_config(new_type, values["config"])
        applied = self.merge(row, values, op, set(), conflicts)
        if "name" in applied:
            others = self.rows(Property, Property.dataset_id == row.dataset_id, Property.id != row.id)
            row.name = deduplicated(row.name, {fold(p.name) for p in others}, 100)
        if "type" in applied:
            self._convert_property(row, old_type, at)

    def _convert_property(self, prop: Property, old_type: str, at: int) -> None:
        """Converts every value of the property to its new type (SPEC 5.5)."""
        new_type = prop.type
        plan = OptionPlan(self, prop)
        source_options = dict(plan.options)
        if new_type not in v.OPTION_TYPES:
            plan.options = {}
        name = f"value:{prop.id}"
        yes = self.yes()
        items = self.rows(Item, Item.dataset_id == prop.dataset_id)
        for item in items:
            current = item.values.get(prop.id)
            if current is None:
                continue
            converted = v.convert(current, old_type, new_type, source_options, plan, yes)
            if converted is not v.DROP:
                converted = v.normalize(new_type, prop.config, converted, plan.options)
            self.set_fields(item, {name: None if converted is v.DROP else converted}, at, self.device)
        plan.create(at, self.device)
        for option in plan.rows.values():
            if old_type in v.OPTION_TYPES and new_type not in v.OPTION_TYPES:
                self.tombstone(option)
            elif new_type == "status" and option.group is None:
                self.set_fields(option, {"group": "todo"}, at, self.device)
            elif new_type != "status" and option.group is not None:
                self.set_fields(option, {"group": None}, at, self.device)
        dataset = self.dataset_of(prop)
        for role, types in ROLE_TYPES.items():
            if getattr(dataset, role) == prop.id and new_type not in types:
                self.set_fields(dataset, {role: None}, at, self.device)

    def purge_property(self, prop: Property, at: int) -> None:
        self.tombstone(prop)
        for option in self.rows(Option, Option.property_id == prop.id):
            self.tombstone(option)
        name = f"value:{prop.id}"
        for item in self.rows(Item, Item.dataset_id == prop.dataset_id):
            if prop.id in item.values:
                self.set_fields(item, {name: None}, at, self.device)
        dataset = self.get(Dataset, prop.dataset_id)
        if dataset is not None and not dataset.deleted:
            for role in ROLE_TYPES:
                if getattr(dataset, role) == prop.id:
                    self.set_fields(dataset, {role: None}, at, self.device)

    # Options

    def _option(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Option, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.purge_option(self.live(Option, op.id), at)
            return
        _, values = validate(OptionFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "property_id", "position")
            prop = self.live(Property, values["property_id"])
            if prop.type not in v.OPTION_TYPES:
                raise OpRejectedError("invalid_parent")
            siblings = self.rows(Option, Option.property_id == prop.id)
            if len(siblings) >= MAX_OPTIONS:
                raise OpRejectedError("too_large")
            data = {**OptionFields().model_dump(), **values}
            data["group"] = _group_for(prop, data["group"])
            data["name"] = deduplicated(data["name"], {fold(o.name) for o in siblings}, 100)
            row = Option(user_id=self.user.id, id=op.id, deleted=False, **data)
            self.stamp_new(row, set(data) - {"property_id"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        if values.get("property_id", row.property_id) != row.property_id:
            raise OpRejectedError("immutable_field")
        prop = self.get(Property, row.property_id)
        if "group" in values and prop is not None:
            values["group"] = _group_for(prop, values["group"])
        applied = self.merge(row, values, op, set(), conflicts)
        if "name" in applied:
            others = self.rows(Option, Option.property_id == row.property_id, Option.id != row.id)
            row.name = deduplicated(row.name, {fold(o.name) for o in others}, 100)

    def purge_option(self, option: Option, at: int) -> None:
        self.tombstone(option)
        prop = self.get(Property, option.property_id)
        if prop is None or prop.deleted:
            return
        name = f"value:{prop.id}"
        for item in self.rows(Item, Item.dataset_id == prop.dataset_id):
            current = item.values.get(prop.id)
            if current == option.id:
                self.set_fields(item, {name: None}, at, self.device)
            elif isinstance(current, list) and option.id in current:
                rest = [i for i in current if i != option.id]  # pyright: ignore[reportUnknownVariableType]
                self.set_fields(item, {name: rest or None}, at, self.device)

    def purge_dataset(self, dataset: Dataset, at: int) -> None:
        raise NotImplementedError  # Provided by the Batch, which knows items and layout.

    def blocks_showing(self, kind: str, target_key: str, target_id: str) -> list[Block]:
        """Dataset blocks of a dataset, or link blocks pointing at a page or dataset."""
        if kind == "dataset":
            return self.rows(Block, Block.kind == "dataset", Block.dataset_id == target_id)
        return [
            b for b in self.rows(Block, Block.kind == "link") if (b.target or {}).get(target_key) == target_id
        ]


def _group_for(prop: Property, group: str | None) -> str | None:
    if prop.type != "status":
        return None
    return group or "todo"
