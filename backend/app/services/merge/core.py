"""The core of a Batch: counter, field metadata, field-level merging and tombstones (SPEC 5)."""

import copy
import json
import uuid
from dataclasses import dataclass, field
from typing import Any, cast

from pydantic import BaseModel, ValidationError
from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session

from app.models import User
from app.models.sync import FieldMeta, Synced
from app.schemas.sync import Op
from app.services import clock

SERVER_DEVICE = "server"
VALUE_PREFIX = "value:"
MISSING: Any = object()

# Kept a row's identity and links, cleared what a user wrote (SPEC 4.1).
_CLEARED: dict[str, Any] = {
    "name": "",
    "title": "",
    "title_name": "",
    "text": "",
    "caption": "",
    "url": "",
    "values": {},
    "reminders": [],
    "default_reminders": [],
    "target": None,
    "place": None,
    "filter": None,
    "config": {},
    "blob_hash": "",
    "body": {"type": "doc", "content": []},
}


class OpRejectedError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


class OpGoneError(Exception):
    pass


def check_uuid(value: str) -> None:
    try:
        if len(value) != 36 or str(uuid.UUID(value)) != value:
            raise ValueError(value)
    except ValueError:
        raise OpRejectedError("invalid_id") from None


def validate[F: BaseModel](model: type[F], fields: dict[str, Any]) -> tuple[F, dict[str, Any]]:
    """The parsed fields and the ones the op actually carries, as plain JSON values."""
    try:
        parsed = model.model_validate(fields)
    except ValidationError as exc:
        first = exc.errors()[0]
        if first["type"] == "extra_forbidden":
            raise OpRejectedError("invalid_field") from None
        location = first["loc"][0] if first["loc"] else ""
        raise OpRejectedError("invalid_content" if location == "body" else "invalid_field") from None
    dumped = parsed.model_dump(exclude_none=False)
    return parsed, {name: _plain(dumped[name]) for name in parsed.model_fields_set}


def _plain(value: Any) -> Any:
    # Rich text keeps the shape the client sent: absent optional parts stay absent.
    if not isinstance(value, dict):
        return value
    doc = cast(dict[str, Any], value)
    return _strip_none(doc) if doc.get("type") == "doc" else doc


def _strip_none(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _strip_none(v) for k, v in value.items() if v is not None}  # pyright: ignore[reportUnknownVariableType]
    if isinstance(value, list):
        return [_strip_none(v) for v in value]  # pyright: ignore[reportUnknownVariableType]
    return value


def require(values: dict[str, Any], *names: str) -> None:
    if any(name not in values for name in names):
        raise OpRejectedError("missing_field")


def json_size(value: Any) -> int:
    return len(json.dumps(value, separators=(",", ":"), ensure_ascii=False))


def read(row: Any, name: str) -> Any:
    if name.startswith(VALUE_PREFIX):
        return row.values.get(name[len(VALUE_PREFIX) :], MISSING)
    return getattr(row, name)


def write(row: Any, name: str, value: Any) -> None:
    if name.startswith(VALUE_PREFIX):
        values = dict(row.values)
        key = name[len(VALUE_PREFIX) :]
        if value is None or value is MISSING:
            values.pop(key, None)
        else:
            values[key] = value
        # A new dict, so the JSON column notices the change.
        row.values = values
        return
    setattr(row, name, value)


@dataclass
class Conflicts:
    """Losing content values per item, kept apart until the op that lost them has fully applied."""

    lost: dict[str, dict[str, Any]] = field(default_factory=dict[str, dict[str, Any]])
    touched: set[str] = field(default_factory=set[str])

    def lose(self, item_id: str, name: str, value: Any) -> None:
        self.touched.add(item_id)
        self.lost.setdefault(item_id, {})[name] = value

    def absorb(self, other: Conflicts) -> None:
        self.touched |= other.touched
        for item_id, values in other.lost.items():
            self.lost.setdefault(item_id, {}).update(values)


class Core:
    """Bookkeeping shared by every entity handler. Always scoped to one user."""

    def __init__(self, db: Session, user: User, device_id: str) -> None:
        self.db = db
        self.user = user
        self.device = device_id
        self.now = clock.now_ms()
        self.changed = False

    # Counter and stamps

    def bump(self) -> int:
        self.user.seq += 1
        self.changed = True
        return self.user.seq

    def stamp_new(self, row: Any, names: set[str], at: int, device: str) -> None:
        seq = self.bump()
        row.seq = seq
        row.field_meta = {name: {"seq": seq, "at": at, "dev": device} for name in names}

    def stamp(self, row: Any, names: set[str], at: int, device: str) -> None:
        """Records a change the server made itself, as a derived change of an op (SPEC 5.5)."""
        if not names:
            return
        seq = self.bump()
        row.seq = seq
        meta: FieldMeta = {k: dict(v) for k, v in row.field_meta.items()}
        for name in names:
            meta[name] = {"seq": seq, "at": at, "dev": device}
        row.field_meta = meta

    def set_fields(self, row: Any, changes: dict[str, Any], at: int, device: str) -> set[str]:
        """Writes the values that differ and stamps them; returns the names that changed."""
        changed = {name for name, value in changes.items() if read(row, name) != value}
        for name in changed:
            write(row, name, changes[name])
        self.stamp(row, changed, at, device)
        return changed

    # Lookups

    def get[T](self, model: type[T], row_id: str) -> T | None:
        return self.db.get(model, (self.user.id, row_id))

    def live[T: Synced](self, model: type[T], row_id: str | None) -> T:
        """A row that exists and is not a tombstone; anything else makes the op `gone`."""
        row = self.get(model, row_id) if row_id else None
        if row is None or row.deleted:
            raise OpGoneError
        return row

    def rows[T: Synced](self, model: type[T], *where: ColumnElement[bool]) -> list[T]:
        """Live rows of the user, ordered by ID so that derived changes run the same way each time."""
        return list(
            self.db.scalars(
                select(model)
                .where(model.user_id == self.user.id, model.deleted.is_(False), *where)
                .order_by(model.id)
            )
        )

    # Merging

    def merge(
        self, row: Any, values: dict[str, Any], op: Op, content: set[str], conflicts: Conflicts
    ) -> set[str]:
        """SPEC 5.4, field by field. Returns the fields whose incoming value was applied."""
        at = min(op.edited_at, self.now)
        meta: FieldMeta = {k: dict(v) for k, v in row.field_meta.items()}
        applied: set[str] = set()
        for name, incoming in values.items():
            if name == "created_at" or read(row, name) == incoming:
                continue
            last = meta.get(name, {"seq": 0, "at": 0, "dev": None})
            concurrent = last["seq"] > op.base_seq and last["dev"] != self.device
            if concurrent and at < last["at"]:
                if name in content:
                    conflicts.lose(row.id, name, incoming)
                continue
            if concurrent and name in content:
                # The overwritten value is already in the pre-batch snapshot the copy starts from.
                conflicts.touched.add(row.id)
            write(row, name, incoming)
            meta[name] = {"seq": 0, "at": at, "dev": self.device}
            applied.add(name)
        if applied:
            seq = self.bump()
            row.seq = seq
            for name in applied:
                meta[name]["seq"] = seq
            row.field_meta = meta
        return applied

    def tombstone(self, row: Any) -> None:
        if row.deleted:
            return
        row.deleted = True
        for name, empty in _CLEARED.items():
            if hasattr(row, name):
                setattr(row, name, copy.deepcopy(empty))
        row.seq = self.bump()
