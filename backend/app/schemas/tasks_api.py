"""The REST API for scripts (SPEC 13): datasets and items, with values keyed by property name."""

from typing import Any

from pydantic import BaseModel, Field

ApiValue = Any


class ApiOption(BaseModel):
    id: str
    name: str
    color: str
    group: str | None = Field(description="todo, progress or done for a status; None otherwise")


class ApiProperty(BaseModel):
    id: str
    name: str
    type: str
    role: str | None = Field(description='"done" or "due" when the property has that role')
    options: list[ApiOption]


class ApiDataset(BaseModel):
    id: str
    name: str
    icon: str
    color: str
    archived: bool
    trashed: bool
    properties: list[ApiProperty]


class ApiItem(BaseModel):
    id: str
    dataset_id: str
    parent_id: str | None
    title: str
    starred: bool
    done: bool
    due: str | None = Field(description="The start of the due value: YYYY-MM-DD or YYYY-MM-DDTHH:MM")
    values: dict[str, ApiValue] = Field(
        description="By property name; options by their names, dates as {start, end}"
    )
    notes: str = Field(description="The notes as plain text")
    trashed: bool
    created_at: int
    updated_at: int
    completed_at: int | None


class ApiItemList(BaseModel):
    items: list[ApiItem]
    total: int


_VALUES = Field(
    default=None,
    description=(
        "By property name. Options by name, created when missing; a multi-select takes a list. "
        "Dates as YYYY-MM-DD or YYYY-MM-DDTHH:MM, or {start, end}. null clears a value."
    ),
)
_DUE = Field(default=None, max_length=16, description="Sets the due property: YYYY-MM-DD or YYYY-MM-DDTHH:MM")


class ApiItemCreate(BaseModel):
    title: str = Field(default="", max_length=1000)
    values: dict[str, ApiValue] | None = _VALUES
    due: str | None = _DUE
    starred: bool = False
    notes: str | None = Field(default=None, max_length=100_000, description="Plain text")
    parent: str | None = Field(default=None, max_length=36, description="Makes it a subtask of this item")


class ApiItemPatch(BaseModel):
    """Only the fields sent change. `due` sent as null clears the due date."""

    title: str | None = Field(default=None, max_length=1000)
    values: dict[str, ApiValue] | None = _VALUES
    due: str | None = _DUE
    starred: bool | None = None
    notes: str | None = Field(default=None, max_length=100_000, description="Plain text")
