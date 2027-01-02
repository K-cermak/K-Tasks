from typing import Any

from sqlalchemy import JSON, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

FieldMeta = dict[str, dict[str, Any]]
Json = dict[str, Any]


class Synced:
    """Bookkeeping columns every synced row carries (SPEC 4.1).

    Rows are keyed by (user_id, id): IDs come from clients, so one user's ID can never reach or
    collide with another user's row. Rows are never deleted, only tombstoned, so the links between
    them are checked by the merge service rather than by foreign keys.
    """

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, sort_order=-1
    )
    id: Mapped[str] = mapped_column(String(36), primary_key=True, sort_order=-1)
    seq: Mapped[int]
    field_meta: Mapped[FieldMeta] = mapped_column(JSON, default=dict)
    deleted: Mapped[bool] = mapped_column(default=False)


def _indexes(table: str, *parents: str) -> tuple[Index, ...]:
    """The pull index on (user_id, seq), and one per parent column for the derived changes."""
    return (
        Index(f"ix_{table}_user_seq", "user_id", "seq"),
        *(Index(f"ix_{table}_{parent}", "user_id", parent) for parent in parents),
    )


class ViewFields:
    """The view settings of a dataset's own screen or of a dataset block (SPEC 6.1, 4.8)."""

    layout: Mapped[str] = mapped_column(String(8))
    filter: Mapped[Json | None] = mapped_column(JSON)
    sorts: Mapped[list[Any]] = mapped_column(JSON)
    group: Mapped[Json | None] = mapped_column(JSON)
    props: Mapped[list[Any]] = mapped_column(JSON)
    calcs: Mapped[Json] = mapped_column(JSON)
    show_done: Mapped[bool]
    done_last: Mapped[bool]
    freeze_title: Mapped[bool]
    card: Mapped[Json] = mapped_column(JSON)


class Dataset(Synced, ViewFields, Base):
    __tablename__ = "datasets"
    __table_args__ = _indexes("datasets")

    kind: Mapped[str] = mapped_column(String(8))
    name: Mapped[str]
    icon: Mapped[str] = mapped_column(String(64))
    color: Mapped[str] = mapped_column(String(16))
    title_name: Mapped[str]
    done_property_id: Mapped[str | None] = mapped_column(String(36))
    due_property_id: Mapped[str | None] = mapped_column(String(36))
    default_reminders: Mapped[list[Any]] = mapped_column(JSON)
    show_count: Mapped[bool]
    position: Mapped[str] = mapped_column(String(128))
    archived: Mapped[bool]
    trashed_at: Mapped[int | None]
    created_at: Mapped[int]
    updated_at: Mapped[int]


class Property(Synced, Base):
    __tablename__ = "properties"
    __table_args__ = _indexes("properties", "dataset_id")

    dataset_id: Mapped[str] = mapped_column(String(36))
    name: Mapped[str]
    type: Mapped[str] = mapped_column(String(16))
    config: Mapped[Json] = mapped_column(JSON)
    position: Mapped[str] = mapped_column(String(128))


class Option(Synced, Base):
    __tablename__ = "options"
    __table_args__ = _indexes("options", "property_id")

    property_id: Mapped[str] = mapped_column(String(36))
    name: Mapped[str]
    color: Mapped[str] = mapped_column(String(16))
    group: Mapped[str | None] = mapped_column(String(8))
    position: Mapped[str] = mapped_column(String(128))


class Item(Synced, Base):
    __tablename__ = "items"
    __table_args__ = _indexes("items", "dataset_id", "parent_id")

    dataset_id: Mapped[str] = mapped_column(String(36))
    parent_id: Mapped[str | None] = mapped_column(String(36))
    title: Mapped[str]
    body: Mapped[Json] = mapped_column(JSON)
    starred: Mapped[bool]
    values: Mapped[Json] = mapped_column(JSON)
    completed_at: Mapped[int | None]
    reminders: Mapped[list[Any]] = mapped_column(JSON)
    position: Mapped[str] = mapped_column(String(128))
    trashed_at: Mapped[int | None]
    conflict_of: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[int]
    updated_at: Mapped[int]


class Attachment(Synced, Base):
    __tablename__ = "attachments"
    __table_args__ = _indexes("attachments", "item_id", "blob_hash")

    item_id: Mapped[str] = mapped_column(String(36))
    blob_hash: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(8))
    mime: Mapped[str] = mapped_column(String(128))
    name: Mapped[str]
    size: Mapped[int]
    width: Mapped[int | None]
    height: Mapped[int | None]
    position: Mapped[str] = mapped_column(String(128))


class Page(Synced, Base):
    __tablename__ = "pages"
    __table_args__ = _indexes("pages")

    name: Mapped[str]
    icon: Mapped[str] = mapped_column(String(64))
    color: Mapped[str] = mapped_column(String(16))
    position: Mapped[str] = mapped_column(String(128))
    archived: Mapped[bool]
    trashed_at: Mapped[int | None]
    created_at: Mapped[int]


class Row(Synced, Base):
    __tablename__ = "rows"
    __table_args__ = _indexes("rows", "page_id")

    page_id: Mapped[str] = mapped_column(String(36))
    position: Mapped[str] = mapped_column(String(128))


class Column(Synced, Base):
    __tablename__ = "columns"
    __table_args__ = _indexes("columns", "row_id")

    row_id: Mapped[str] = mapped_column(String(36))
    width: Mapped[int]
    position: Mapped[str] = mapped_column(String(128))


class Block(Synced, ViewFields, Base):
    """One table for the twelve kinds; the fields a kind does not use keep their defaults (SPEC 4.1)."""

    __tablename__ = "blocks"
    __table_args__ = _indexes("blocks", "page_id", "column_id", "dataset_id")

    page_id: Mapped[str] = mapped_column(String(36))
    column_id: Mapped[str] = mapped_column(String(36))
    position: Mapped[str] = mapped_column(String(128))
    kind: Mapped[str] = mapped_column(String(16))
    height: Mapped[int | None]
    dataset_id: Mapped[str | None] = mapped_column(String(36))
    text: Mapped[str]
    body: Mapped[Json] = mapped_column(JSON)
    icon: Mapped[str] = mapped_column(String(64))
    color: Mapped[str] = mapped_column(String(16))
    style: Mapped[str] = mapped_column(String(8))
    screen: Mapped[str] = mapped_column(String(8))
    title: Mapped[str]
    target: Mapped[Json | None] = mapped_column(JSON)
    url: Mapped[str]
    blob_hash: Mapped[str | None] = mapped_column(String(64))
    mime: Mapped[str | None] = mapped_column(String(128))
    image_width: Mapped[int | None]
    image_height: Mapped[int | None]
    caption: Mapped[str]
    face: Mapped[str] = mapped_column(String(8))
    seconds: Mapped[bool]
    zone: Mapped[str] = mapped_column(String(64))
    show_zone: Mapped[bool]
    place: Mapped[Json | None] = mapped_column(JSON)
    forecast: Mapped[bool]
    unit: Mapped[str] = mapped_column(String(1))
    colored: Mapped[bool]
    show_header: Mapped[bool]
    date: Mapped[str] = mapped_column(String(16))
    precision: Mapped[str] = mapped_column(String(8))
    yearly: Mapped[bool]
    show_date: Mapped[bool]
    background: Mapped[str] = mapped_column(String(16))
    always_edit: Mapped[bool]
    calendars: Mapped[list[Any]] = mapped_column(JSON)
    days: Mapped[int]
    show_location: Mapped[bool]
    show_tags: Mapped[bool]
    only_tags: Mapped[list[Any]] = mapped_column(JSON)


SYNCED_MODELS = (Dataset, Property, Option, Item, Attachment, Page, Row, Column, Block)


class AppliedOp(Base):
    """Results of pushed ops, so a retried push is answered without applying anything twice."""

    __tablename__ = "applied_ops"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    op_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    result: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[int] = mapped_column(index=True)


class Blob(Base):
    __tablename__ = "blobs"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(8))
    size: Mapped[int]
    mime: Mapped[str] = mapped_column(String(128))
    # A file's name as first uploaded, for the download; empty for images.
    name: Mapped[str]
    created_at: Mapped[int]
