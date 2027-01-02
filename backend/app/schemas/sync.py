import re
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.richtext import RichDoc, empty_doc
from app.schemas.views import (
    Calcs,
    Card,
    Color,
    Filter,
    Grouping,
    Layout,
    Props,
    Reminders,
    Sorts,
    default_card,
)
from app.services.positions import InvalidKeyError, validate_key
from app.services.zones import ZONES

MAX_OPS_PER_PUSH = 200
MAX_PULL_WINDOW = 1000

Uuid = Annotated[
    str, StringConstraints(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
]
Timestamp = Annotated[int, Field(ge=0)]


def _check_position(value: str) -> str:
    try:
        validate_key(value)
    except InvalidKeyError as exc:
        raise ValueError("invalid position") from exc
    return value


Position = Annotated[str, StringConstraints(max_length=128), AfterValidator(_check_position)]


def _check_zone(value: str) -> str:
    if value and value not in ZONES:
        raise ValueError("unknown time zone")
    return value


# Empty follows the profile's time zone.
ZoneOrEmpty = Annotated[str, AfterValidator(_check_zone)]


def _check_moment(value: str) -> str:
    # fromisoformat also reads other spellings of a date, which the client would not.
    if value and not re.fullmatch(r"[1-9]\d{3}-\d{2}-\d{2}(T\d{2}:\d{2})?", value, re.ASCII):
        raise ValueError("invalid date")
    if value:
        datetime.fromisoformat(value)
    return value


# YYYY-MM-DD or YYYY-MM-DDTHH:MM, without a zone; empty before one is chosen.
MomentOrEmpty = Annotated[str, AfterValidator(_check_moment)]


class Op(BaseModel):
    op_id: Uuid
    entity: str = Field(max_length=32)
    id: str = Field(max_length=80)
    kind: Literal["upsert", "purge"]
    fields: dict[str, Any] = {}
    base_seq: int = Field(ge=0)
    edited_at: Timestamp


class PushRequest(BaseModel):
    device_id: str = Field(min_length=1, max_length=64)
    ops: list[Op] = Field(max_length=MAX_OPS_PER_PUSH)


class OpResult(BaseModel):
    op_id: str
    status: Literal["applied", "gone", "rejected"]
    error: str | None = None


class PushResponse(BaseModel):
    seq: int
    results: list[OpResult]


PropertyType = Literal[
    "text",
    "number",
    "checkbox",
    "date",
    "select",
    "multi",
    "status",
    "rating",
    "url",
    "email",
    "phone",
    "created",
    "edited",
    "completed",
]
StatusGroup = Literal["todo", "progress", "done"]
BlockKind = Literal[
    "dataset",
    "screen",
    "heading",
    "text",
    "link",
    "image",
    "divider",
    "web",
    "clock",
    "weather",
    "countdown",
    "calendar",
]
Icon = Annotated[str, StringConstraints(max_length=64, pattern=r"^[a-z0-9-]*$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
BlobHash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Mime = Annotated[str, StringConstraints(max_length=128, pattern=r"^[a-z0-9.+-]+/[a-z0-9.+-]+$")]
Pixels = Annotated[int, Field(ge=1, le=100_000)]
HttpUrl = Annotated[str, StringConstraints(max_length=2048, pattern=r"^https?://[^\s/?#]\S*$")]


# The fields a client may set on each entity. A field left out of an op is not in model_fields_set;
# the defaults fill in a newly created row. Item values travel as "value:<property id>" beside them.


class _Fields(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ViewSettings(_Fields):
    layout: Layout = "list"
    filter: Filter | None = None
    sorts: Sorts = []
    group: Grouping | None = None
    props: Props = []
    calcs: Calcs = {}
    show_done: bool = True
    done_last: bool = True
    freeze_title: bool = True
    card: Card = Field(default_factory=default_card)


VIEW_FIELDS = frozenset(ViewSettings.model_fields)


class DatasetFields(ViewSettings):
    kind: Literal["dataset", "template"] = "dataset"
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    icon: Icon = "list-checks"
    color: Color = "graphite"
    title_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    done_property_id: Uuid | None = None
    due_property_id: Uuid | None = None
    default_reminders: Reminders = []
    show_count: bool = True
    position: Position = ""
    archived: bool = False
    trashed_at: Timestamp | None = None
    created_at: Timestamp = 0


class PropertyFields(_Fields):
    dataset_id: Uuid = ""
    name: Name = "Property"
    type: PropertyType = "text"
    # Checked against the type by the merge service, which also fills in the defaults (SPEC 4.3).
    config: dict[str, Any] = {}
    position: Position = ""


class OptionFields(_Fields):
    property_id: Uuid = ""
    name: Name = "Option"
    color: Color = "graphite"
    group: StatusGroup | None = None
    position: Position = ""


class ItemFields(_Fields):
    dataset_id: Uuid = ""
    parent_id: Uuid | None = None
    title: Annotated[str, StringConstraints(max_length=1000)] = ""
    body: RichDoc = Field(default_factory=empty_doc)
    starred: bool = False
    completed_at: Timestamp | None = None
    reminders: Reminders = []
    position: Position = ""
    trashed_at: Timestamp | None = None
    # Clients can only dismiss the conflict marker; the server sets it on conflict copies.
    conflict_of: None = None
    created_at: Timestamp = 0


class AttachmentFields(_Fields):
    item_id: Uuid = ""
    blob_hash: BlobHash = ""
    kind: Literal["image", "file"] = "image"
    mime: Mime = "application/octet-stream"
    name: Annotated[str, StringConstraints(max_length=255)] = ""
    size: Annotated[int, Field(ge=0)] = 0
    width: Pixels | None = None
    height: Pixels | None = None
    position: Position = ""


class PageFields(_Fields):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""
    icon: Icon = "layout-dashboard"
    color: Color = "graphite"
    position: Position = ""
    archived: bool = False
    trashed_at: Timestamp | None = None
    created_at: Timestamp = 0


class RowFields(_Fields):
    page_id: Uuid = ""
    position: Position = ""


class ColumnFields(_Fields):
    row_id: Uuid = ""
    width: Annotated[int, Field(ge=2, le=12)] = 12
    position: Position = ""


class PageTarget(_Fields):
    page: Uuid


class DatasetTarget(_Fields):
    dataset: Uuid


class UrlTarget(_Fields):
    url: HttpUrl


class Place(_Fields):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    lat: Annotated[float, Field(ge=-90, le=90)]
    lon: Annotated[float, Field(ge=-180, le=180)]


TagName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class CalendarSource(_Fields):
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] = ""
    url: HttpUrl
    color: Color = "blue"


class BlockFields(ViewSettings):
    page_id: Uuid = ""
    column_id: Uuid = ""
    position: Position = ""
    kind: BlockKind = "text"
    height: Annotated[int, Field(ge=160, le=1200, multiple_of=8)] | None = None
    dataset_id: Uuid | None = None
    text: Annotated[str, StringConstraints(max_length=200)] = ""
    body: RichDoc = Field(default_factory=empty_doc)
    icon: Icon = ""
    color: Color = "graphite"
    style: Literal["line", "space"] = "line"
    screen: Literal["today", "upcoming", "starred"] = "today"
    title: Annotated[str, StringConstraints(max_length=200)] = ""
    target: PageTarget | DatasetTarget | UrlTarget | None = None
    url: Annotated[str, StringConstraints(max_length=2048, pattern=r"^(https://[^\s/?#]+[^\s]*)?$")] = ""
    blob_hash: BlobHash | None = None
    mime: Mime | None = None
    image_width: Pixels | None = None
    image_height: Pixels | None = None
    caption: Annotated[str, StringConstraints(max_length=500)] = ""
    face: Literal["digital", "analog"] = "digital"
    seconds: bool = False
    zone: ZoneOrEmpty = ""
    show_zone: bool = True
    place: Place | None = None
    forecast: bool = False
    unit: Literal["c", "f"] = "c"
    colored: bool = False
    show_header: bool = True
    date: MomentOrEmpty = ""
    precision: Literal["days", "minutes", "seconds"] = "days"
    yearly: bool = False
    show_date: bool = True
    background: Color | Literal[""] = ""
    always_edit: bool = False
    calendars: Annotated[list[CalendarSource], Field(max_length=5)] = []
    days: Literal[1, 7, 14, 30] = 7
    show_location: bool = True
    show_tags: bool = True
    only_tags: Annotated[list[TagName], Field(max_length=20)] = []


# Rows as a pull returns them: every column but the user and the field metadata.


class _Row(BaseModel):
    id: str
    seq: int
    deleted: bool


class ViewRow(BaseModel):
    layout: str
    filter: dict[str, Any] | None
    sorts: list[Any]
    group: dict[str, Any] | None
    props: list[Any]
    calcs: dict[str, Any]
    show_done: bool
    done_last: bool
    freeze_title: bool
    card: dict[str, Any]


class DatasetRow(_Row, ViewRow):
    kind: str
    name: str
    icon: str
    color: str
    title_name: str
    done_property_id: str | None
    due_property_id: str | None
    default_reminders: list[Any]
    show_count: bool
    position: str
    archived: bool
    trashed_at: int | None
    created_at: int
    updated_at: int


class PropertyRow(_Row):
    dataset_id: str
    name: str
    type: str
    config: dict[str, Any]
    position: str


class OptionRow(_Row):
    property_id: str
    name: str
    color: str
    group: str | None
    position: str


class ItemRow(_Row):
    dataset_id: str
    parent_id: str | None
    title: str
    body: dict[str, Any]
    starred: bool
    values: dict[str, Any]
    completed_at: int | None
    reminders: list[Any]
    position: str
    trashed_at: int | None
    conflict_of: str | None
    created_at: int
    updated_at: int


class AttachmentRow(_Row):
    item_id: str
    blob_hash: str
    kind: str
    mime: str
    name: str
    size: int
    width: int | None
    height: int | None
    position: str


class PageRow(_Row):
    name: str
    icon: str
    color: str
    position: str
    archived: bool
    trashed_at: int | None
    created_at: int


class RowRow(_Row):
    page_id: str
    position: str


class ColumnRow(_Row):
    row_id: str
    width: int
    position: str


class BlockRow(_Row, ViewRow):
    page_id: str
    column_id: str
    position: str
    kind: str
    height: int | None
    dataset_id: str | None
    text: str
    body: dict[str, Any]
    icon: str
    color: str
    style: str
    screen: str
    title: str
    target: dict[str, Any] | None
    url: str
    blob_hash: str | None
    mime: str | None
    image_width: int | None
    image_height: int | None
    caption: str
    face: str
    seconds: bool
    zone: str
    show_zone: bool
    place: dict[str, Any] | None
    forecast: bool
    unit: str
    colored: bool
    show_header: bool
    date: str
    precision: str
    yearly: bool
    show_date: bool
    background: str
    always_edit: bool
    calendars: list[Any]
    days: int
    show_location: bool
    show_tags: bool
    only_tags: list[str]


class Changes(BaseModel):
    """The rows changed in a pull window, one list per entity (SPEC 5.1)."""

    datasets: list[DatasetRow] = []
    properties: list[PropertyRow] = []
    options: list[OptionRow] = []
    items: list[ItemRow] = []
    attachments: list[AttachmentRow] = []
    pages: list[PageRow] = []
    rows: list[RowRow] = []
    columns: list[ColumnRow] = []
    blocks: list[BlockRow] = []


class PullResponse(BaseModel):
    seq: int
    has_more: bool
    changes: Changes
