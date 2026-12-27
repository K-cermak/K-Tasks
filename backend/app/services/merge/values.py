"""Property values: what is valid for a type, and the conversions between types (SPEC 4.3, 5.2, 5.5).

Pure functions over plain values. The TypeScript twin in the client follows the same rules, and both
are tested against shared/fixtures/conversions.json.
"""

import math
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, Protocol

OPTION_TYPES = frozenset({"select", "multi", "status"})
READ_ONLY = frozenset({"created", "edited", "completed"})
MAX_TEXT = 10_000
MAX_MULTI = 100
MAX_SAFE_INTEGER = 2**53 - 1
TRUTHY = frozenset({"true", "yes", "1", "x"})


class _Drop:
    """The value does not survive; the item has no value for the property afterwards."""

    def __repr__(self) -> str:
        return "DROP"


DROP: Any = _Drop()


@dataclass(frozen=True)
class OptionInfo:
    id: str
    name: str
    position: str
    group: str | None
    color: str


class OptionSink(Protocol):
    """The options of the property a value is converted into."""

    @property
    def options(self) -> dict[str, OptionInfo]: ...

    def option_for(self, name: str, group: str | None) -> str:
        """The ID of the option with this name, created if missing (deterministically)."""
        ...


_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_DATE_TIME = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
# One host character is enough: with `+` it would overlap with \S*, and a long string that does not
# match would take quadratic time.
_URL = re.compile(r"^https?://[^\s/?#]\S*$")
_EMAIL = re.compile(r"^[^\s@]+@[^\s@]+$")
_PHONE = re.compile(r"^[0-9 +\-()./]+$")
_NUMBER = re.compile(r"^[+-]?[0-9]+([.,][0-9]+)?$")
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
TEXTUAL = frozenset({"text", "url", "email", "phone"})


def _date_text(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    if _DATE.match(value):
        fmt = "%Y-%m-%d"
    elif _DATE_TIME.match(value):
        fmt = "%Y-%m-%dT%H:%M"
    else:
        return False
    try:
        datetime.strptime(value, fmt)
    except ValueError:
        return False
    return True


def valid_url(text: str) -> bool:
    return len(text) <= 2048 and bool(_URL.match(text))


def valid_email(text: str) -> bool:
    return len(text) <= 320 and bool(_EMAIL.match(text))


def valid_phone(text: str) -> bool:
    return len(text) <= 64 and bool(_PHONE.match(text)) and any(c.isdigit() for c in text)


def _number(value: Any) -> int | float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        # Only where JavaScript holds the integer exactly, so both sides store the same number.
        if value.is_integer() and abs(value) <= MAX_SAFE_INTEGER:
            return int(value)
    return value


def fits(prop_type: str, raw: Any) -> bool:
    """Whether a value has the shape of the type, before its content is checked."""
    match prop_type:
        case "text" | "url" | "email" | "phone" | "select" | "status":
            return isinstance(raw, str)
        case "number":
            return _number(raw) is not None
        case "rating":
            return isinstance(raw, int) and not isinstance(raw, bool)
        case "checkbox":
            return isinstance(raw, bool)
        case "date":
            return isinstance(raw, dict) and "start" in raw
        case "multi":
            return isinstance(raw, list)
        case _:
            return False


def suggested_type(raw: Any) -> str | None:
    """The type a value of the wrong shape is read as before it is coerced (SPEC 5.2)."""
    if isinstance(raw, bool):
        return "checkbox"
    if isinstance(raw, str):
        return "text"
    if _number(raw) is not None:
        return "number"
    if isinstance(raw, dict) and "start" in raw:
        return "date"
    if isinstance(raw, list):
        return "multi"
    return None


def _check_date(raw: dict[str, Any], config: dict[str, Any]) -> Any:
    if set(raw) - {"start", "end"} or not _date_text(raw["start"]):
        return DROP
    end = raw.get("end")
    if end is None:
        return {"start": raw["start"]}
    if not config.get("range") or not _date_text(end):
        return DROP
    if len(end) != len(raw["start"]) or end < raw["start"]:
        return DROP
    return {"start": raw["start"], "end": end}


def normalize(prop_type: str, config: dict[str, Any], raw: Any, options: dict[str, OptionInfo]) -> Any:
    """A value of the right shape as stored, or DROP when its content is not valid (SPEC 4.3)."""
    match prop_type:
        case "text":
            return raw if len(raw) <= MAX_TEXT else DROP
        case "number":
            return _number(raw)
        case "checkbox":
            return raw
        case "rating":
            return raw if 1 <= raw <= 5 else DROP
        case "date":
            return _check_date(raw, config)
        case "select" | "status":
            return raw if raw in options else DROP
        case "multi":
            ids: list[str] = []
            for value in raw:
                if isinstance(value, str) and value in options and value not in ids:
                    ids.append(value)
            return ids[:MAX_MULTI] if ids else DROP
        case "url":
            return raw if valid_url(raw) else DROP
        case "email":
            return raw if valid_email(raw) else DROP
        case "phone":
            return raw if valid_phone(raw) else DROP
        case _:
            return DROP


def number_text(value: int | float) -> str:
    """Plain decimal notation with the shortest digits that read back as the same number."""
    if isinstance(value, int):
        return str(value)
    return format(Decimal(repr(value)).normalize(), "f")


def display_text(prop_type: str, value: Any, options: dict[str, OptionInfo]) -> str:
    """What a value reads as, for a conversion to text (SPEC 5.5)."""
    match prop_type:
        case "text" | "url" | "email" | "phone":
            return value
        case "number":
            return number_text(value)
        case "checkbox":
            return "true" if value else "false"
        case "rating":
            return str(value)
        case "date":
            return f"{value['start']}/{value['end']}" if value.get("end") else value["start"]
        case "select" | "status":
            option = options.get(value)
            return option.name if option else ""
        case "multi":
            chosen = sorted((options[i] for i in value if i in options), key=lambda o: (o.position, o.id))
            return ", ".join(o.name for o in chosen)
        case _:
            return ""


def parse_number(text: str) -> int | float | None:
    compact = "".join(text.split())
    if not _NUMBER.match(compact):
        return None
    parsed = float(compact.replace(",", "."))
    return _number(parsed)


def _from_text(text: str, target: str, sink: OptionSink) -> Any:
    trimmed = text.strip()
    match target:
        case "number":
            number = parse_number(text)
            return DROP if number is None else number
        case "select" | "status":
            return sink.option_for(trimmed, "todo" if target == "status" else None) if trimmed else DROP
        case "multi":
            ids: list[str] = []
            for part in text.split(","):
                name = part.strip()
                if name and (option := sink.option_for(name, None)) not in ids:
                    ids.append(option)
            return ids[:MAX_MULTI] if ids else DROP
        case "checkbox":
            return trimmed.lower() in TRUTHY
        case "date":
            return {"start": trimmed} if _date_text(trimmed) else DROP
        case "url":
            return trimmed if valid_url(trimmed) else DROP
        case "email":
            return trimmed if valid_email(trimmed) else DROP
        case "phone":
            return trimmed if valid_phone(trimmed) else DROP
        case _:
            return DROP


def convert(
    value: Any, source: str, target: str, source_options: dict[str, OptionInfo], sink: OptionSink, yes: str
) -> Any:
    """A valid value of the source type as a value of the target type, or DROP (SPEC 5.5).

    `yes` is the name of the option a checked checkbox becomes, in the account's language.
    """
    if source == target:
        return value
    if target == "text":
        text = display_text(source, value, source_options)
        return text[:MAX_TEXT] if text else DROP
    if source == "text":
        return _from_text(value, target, sink)
    pair = (source, target)
    if pair in {("select", "status"), ("status", "select")}:
        return value if value in sink.options else DROP
    if source in {"select", "status"} and target == "multi":
        return [value] if value in sink.options else DROP
    if source == "multi" and target in {"select", "status"}:
        chosen = sorted(
            (source_options[i] for i in value if i in source_options), key=lambda o: (o.position, o.id)
        )
        return chosen[0].id if chosen and chosen[0].id in sink.options else DROP
    if pair == ("number", "rating"):
        rounded = math.floor(value + 0.5)
        return DROP if rounded <= 0 else min(rounded, 5)
    if pair == ("rating", "number"):
        return value
    if source == "checkbox" and target in OPTION_TYPES:
        if not value:
            return DROP
        option = sink.option_for(yes, "todo" if target == "status" else None)
        return [option] if target == "multi" else option
    return DROP


def coerce(
    prop_type: str,
    config: dict[str, Any],
    raw: Any,
    sink: OptionSink,
    yes: str,
    retired: frozenset[str] = frozenset(),
) -> Any:
    """A written value as stored for the property: checked, converted from the type its shape
    suggests when it does not fit, or DROP (SPEC 5.2).

    `retired` holds the IDs of the property's options, live or tombstoned, which a text property
    never stores as text.
    """
    if isinstance(raw, str):
        if prop_type in {"select", "status"} and not _UUID.match(raw):
            converted = convert(raw, "text", prop_type, sink.options, sink, yes)
            return DROP if converted is DROP else normalize(prop_type, config, converted, sink.options)
        if prop_type in TEXTUAL and raw in retired:
            return DROP
    if fits(prop_type, raw):
        return normalize(prop_type, config, raw, sink.options)
    source = suggested_type(raw)
    if source is None:
        return DROP
    # A value of another shape is read as that type first, with the property's own options.
    valid = normalize(source, {"range": True}, raw, sink.options) if fits(source, raw) else DROP
    if valid is DROP:
        return DROP
    converted = convert(valid, source, prop_type, sink.options, sink, yes)
    if converted is DROP:
        return DROP
    return normalize(prop_type, config, converted, sink.options)
