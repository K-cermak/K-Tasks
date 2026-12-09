"""The JSON fields of SPEC 4.8: view settings and reminders. Shape and size only, never meaning."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

MAX_CONDITIONS = 50
MAX_SORTS = 10
MAX_REMINDERS = 10

PALETTE = (
    "red",
    "orange",
    "amber",
    "lime",
    "green",
    "teal",
    "cyan",
    "blue",
    "indigo",
    "violet",
    "pink",
    "brown",
    "graphite",
)
Color = Literal[
    "red",
    "orange",
    "amber",
    "lime",
    "green",
    "teal",
    "cyan",
    "blue",
    "indigo",
    "violet",
    "pink",
    "brown",
    "graphite",
]

# A property ID, or one of the built-in fields a view can name.
Ref = Annotated[str, StringConstraints(max_length=36, pattern=r"^([0-9a-f-]{36}|title|star|done)$")]
DateText = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]
TimeText = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class _Json(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


Operator = Literal[
    "contains",
    "not_contains",
    "is",
    "is_not",
    "starts_with",
    "ends_with",
    "empty",
    "not_empty",
    "eq",
    "ne",
    "lt",
    "le",
    "gt",
    "ge",
    "checked",
    "unchecked",
    "before",
    "after",
    "on_or_before",
    "on_or_after",
    "within",
    "any_of",
    "none_of",
    "all_of",
    "group_any_of",
]
Relative = Literal[
    "today",
    "tomorrow",
    "yesterday",
    "this_week",
    "last_week",
    "next_week",
    "this_month",
    "last_month",
    "next_month",
    "this_year",
    "last_year",
    "next_year",
    "past_days",
    "next_days",
]


class AbsoluteDate(_Json):
    date: DateText


class RelativeDate(_Json):
    rel: Relative
    n: int | None = Field(default=None, ge=1, le=3650)


FilterValue = (
    Annotated[str, StringConstraints(max_length=1000)]
    | Annotated[float, Field(allow_inf_nan=False)]
    | Annotated[list[Annotated[str, StringConstraints(max_length=36)]], Field(max_length=500)]
    | AbsoluteDate
    | RelativeDate
    | None
)


class Condition(_Json):
    prop: Ref
    cond: Operator
    value: FilterValue = None


class ConditionGroup(_Json):
    op: Literal["and", "or"]
    items: list[Condition]


class Filter(_Json):
    op: Literal["and", "or"]
    items: list[Condition | ConditionGroup]

    @model_validator(mode="after")
    def _bounded(self) -> Filter:
        count = sum(len(i.items) if isinstance(i, ConditionGroup) else 1 for i in self.items)
        if count > MAX_CONDITIONS:
            raise ValueError(f"at most {MAX_CONDITIONS} conditions")
        return self


class Sort(_Json):
    prop: Ref
    dir: Literal["asc", "desc"]


class Grouping(_Json):
    prop: Annotated[str, StringConstraints(max_length=36)]
    by: Literal["option", "status_group", "day", "week", "month", "year", "due"]
    hide_empty: bool = False
    hidden: list[Annotated[str, StringConstraints(max_length=36)]] = Field(default=[], max_length=600)


class VisibleProp(_Json):
    id: Ref
    width: int | None = Field(default=None, ge=40, le=2000)


Calc = Literal[
    "count_all",
    "count_values",
    "count_empty",
    "count_unique",
    "percent_empty",
    "percent_not_empty",
    "sum",
    "average",
    "median",
    "min",
    "max",
    "range",
    "earliest",
    "latest",
    "date_range",
    "checked",
    "unchecked",
    "percent_checked",
    "percent_done",
]


class Card(_Json):
    size: Literal["small", "medium", "large"]
    cover: bool


class BeforeReminder(_Json):
    """Minutes before a due value with a time; 0 is at the time."""

    before: int = Field(ge=0, le=40_320)


class DayReminder(_Json):
    """A time of day, a number of days before a date-only due value."""

    days: int = Field(ge=0, le=28)
    at: TimeText


Reminder = BeforeReminder | DayReminder
Reminders = Annotated[list[Reminder], Field(max_length=MAX_REMINDERS)]
Sorts = Annotated[list[Sort], Field(max_length=MAX_SORTS)]
Props = Annotated[list[VisibleProp], Field(max_length=101)]
Calcs = Annotated[dict[Ref, Calc], Field(max_length=101)]
Layout = Literal["list", "table", "board", "gallery"]


def default_card() -> Card:
    return Card(size="medium", cover=True)
