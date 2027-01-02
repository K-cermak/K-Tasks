# icalendar's components and properties are dynamically typed; strict mode would flag every use.
# pyright: basic
"""Reading iCalendar for calendar blocks (SPEC 7.13): VEVENTs and their occurrences in a range.

Ported from K-Calendar (its SPEC 5 and 10). A series is expanded in wall-clock time from its local
start, so 09:00 stays 09:00 across a daylight saving change, and each occurrence is converted to an
instant on its own.
"""

import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import icalendar
from dateutil.rrule import rrulestr
from icalendar.timezone.windows_to_olson import WINDOWS_TO_OLSON

from app.services import zones

MAX_EVENTS = 500
MAX_TAGS = 20
# dateutil walks a rule from its first occurrence, even to reach a range years later. These bound
# that walk, for one series and for the whole calendar.
MAX_SCAN = 100_000
MAX_EXPAND_S = 10
# Sub-daily series would hit MAX_SCAN within months and then quietly lose occurrences.
_FREQUENCIES = frozenset({"DAILY", "WEEKLY", "MONTHLY", "YEARLY"})
_KEY_FORMAT = "%Y%m%dT%H%M%S"


class IcsError(Exception):
    """The file, or something in one VEVENT, cannot be read."""


@dataclass
class Moment:
    """A DTSTART, DTEND, EXDATE or RECURRENCE-ID value, still in the terms the file used."""

    value: datetime | date
    zone: str | None  # IANA zone, "UTC", or None for floating times and dates


@dataclass
class Event:
    uid: str
    title: str
    description: str
    location: str
    tags: list[str]
    all_day: bool
    start: datetime  # wall-clock time in zone, or midnight for all-day events
    end: datetime
    zone: str | None  # None for all-day events, which float
    rrule: str | None
    exdates: list[Moment] = field(default_factory=list[Moment])
    recurrence_id: Moment | None = None
    cancelled: bool = False


@dataclass
class Occurrence:
    event: Event
    start: datetime  # wall-clock times in the zone of the reader
    end: datetime


def _to_utc(local: datetime, zone: str) -> datetime:
    return local.replace(tzinfo=ZoneInfo(zone), fold=0).astimezone(UTC)


def _to_local(instant: datetime, zone: str) -> datetime:
    return instant.astimezone(ZoneInfo(zone)).replace(tzinfo=None)


def _midnight(day: date) -> datetime:
    return datetime(day.year, day.month, day.day)


# Reading


def _zone_name(value: datetime, tzid: str | None) -> str | None:
    """The IANA name for an aware value, or None when only its offsets are known.

    Outlook writes Windows names ("Central Europe Standard Time"); those map to IANA names.
    """
    for candidate in (getattr(value.tzinfo, "key", None), tzid):
        if candidate in zones.ZONES:
            return candidate
        if candidate in WINDOWS_TO_OLSON:
            return WINDOWS_TO_OLSON[candidate]
    if value.utcoffset() == timedelta(0) and (tzid is None or tzid.upper() in {"UTC", "Z", "GMT"}):
        return "UTC"
    return None


def _moment(value: Any, tzid: str | None) -> Moment:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return Moment(value, None)
        name = _zone_name(value, tzid)
        # A zone known only by its VTIMEZONE offsets: keep the instant, in UTC.
        return Moment(value if name else value.astimezone(UTC), name or "UTC")
    if isinstance(value, date):
        return Moment(value, None)
    raise IcsError(f"Unsupported date value {value!r}")


def _property(component: Any, name: str) -> Moment | None:
    prop = component.get(name)
    return None if prop is None else _moment(prop.dt, prop.params.get("TZID"))


def _local_in(moment: Moment, zone: str | None, *, all_day: bool) -> datetime:
    """A moment as wall-clock time in an event's zone (or a midnight for all-day events)."""
    value = moment.value
    if not isinstance(value, datetime):
        return _midnight(value)
    if all_day:
        return _midnight(value.date())
    return value if value.tzinfo is None else _to_local(value, zone or "UTC")


def _text(component: Any, name: str, limit: int) -> str:
    value = component.get(name)
    return str(value).strip()[:limit] if value is not None else ""


def _tags(component: Any) -> list[str]:
    """The names in CATEGORIES, which may come as one property or several."""
    raw = component.get("CATEGORIES") or []
    groups = raw if isinstance(raw, list) else [raw]
    names = [str(name).strip()[:100] for group in groups for name in getattr(group, "cats", [group])]
    return list(dict.fromkeys(name for name in names if name))[:MAX_TAGS]


def _rule(text: str, *, all_day: bool, zone: str | None) -> str:
    """A rule with UNTIL as wall-clock time, in which the series is expanded."""
    parts = dict(part.strip().upper().split("=", 1) for part in text.split(";") if part.strip())
    if parts.get("FREQ") not in _FREQUENCIES:
        raise IcsError(f"Events cannot repeat by {text!r}")
    if until := parts.get("UNTIL"):
        if len(until) == 8:
            day = datetime.strptime(until, "%Y%m%d")
            moment = day if all_day else day + timedelta(days=1, seconds=-1)
        else:
            moment = datetime.strptime(until.rstrip("Z"), _KEY_FORMAT)
            if until.endswith("Z"):
                moment = _to_local(moment.replace(tzinfo=UTC), zone or "UTC")
        parts["UNTIL"] = moment.strftime("%Y%m%d" if all_day else _KEY_FORMAT)
    rule = ";".join(f"{key}={value}" for key, value in parts.items())
    rrulestr(rule, dtstart=datetime(2000, 1, 1))  # raises for a rule that cannot be read
    return rule


def _parse_event(component: Any, default_zone: str) -> Event:
    start = _property(component, "DTSTART")
    if start is None:
        raise IcsError("The event has no start")
    all_day = not isinstance(start.value, datetime)
    zone = None if all_day else (start.zone or default_zone)
    start_local = _local_in(start, zone, all_day=all_day)
    end = _property(component, "DTEND")
    if end is not None:
        end_local = _local_in(end, zone, all_day=all_day)
    elif component.get("DURATION") is not None:
        end_local = start_local + component["DURATION"].dt
    else:
        end_local = start_local
    if all_day and end_local <= start_local:
        end_local = start_local + timedelta(days=1)
    if end_local < start_local:
        raise IcsError("The event ends before it starts")

    raw_rule = component.get("RRULE")
    if isinstance(raw_rule, list):
        raw_rule = raw_rule[0]
    raw_exdates = component.get("EXDATE") or []
    groups = raw_exdates if isinstance(raw_exdates, list) else [raw_exdates]
    return Event(
        uid=_text(component, "UID", 255),
        title=_text(component, "SUMMARY", 500),
        description=_text(component, "DESCRIPTION", 5_000),
        location=_text(component, "LOCATION", 500),
        tags=_tags(component),
        all_day=all_day,
        start=start_local,
        end=end_local,
        zone=zone,
        rrule=_rule(raw_rule.to_ical().decode(), all_day=all_day, zone=zone) if raw_rule else None,
        exdates=[_moment(item.dt, group.params.get("TZID")) for group in groups for item in group.dts],
        recurrence_id=_property(component, "RECURRENCE-ID"),
        cancelled=_text(component, "STATUS", 20).upper() == "CANCELLED",
    )


def parse(data: bytes, default_zone: str) -> list[Event]:
    """Every VEVENT that can be read; floating times are in default_zone."""
    try:
        calendars = icalendar.Calendar.from_ical(data, multiple=True)
    except (ValueError, IndexError, KeyError) as exc:
        raise IcsError(f"This is not an iCalendar file: {exc}") from None
    if not calendars:
        raise IcsError("This is not an iCalendar file")
    events: list[Event] = []
    for cal in calendars:
        for component in cal.walk("VEVENT"):
            try:
                events.append(_parse_event(component, default_zone))
            except IcsError, ValueError, TypeError, AttributeError, KeyError, OverflowError:
                continue  # one broken event does not hide the others
    return events


# Expansion


def _starts(event: Event, hidden: set[datetime], first: datetime, last: datetime) -> list[datetime]:
    """The local starts of a series from first to last, without the hidden ones."""
    assert event.rrule is not None
    result: list[datetime] = []
    for scanned, start in enumerate(rrulestr(event.rrule, dtstart=event.start)):
        if start > last or scanned >= MAX_SCAN or len(result) >= MAX_EVENTS:
            break
        if start >= first and start not in hidden:
            result.append(start)
    return result


def expand(events: list[Event], start: datetime, end: datetime, zone: str) -> list[Occurrence]:
    """What falls into [start, end), wall-clock times in zone, ordered; at most MAX_EVENTS."""
    range_start, range_end = _to_utc(start, zone), _to_utc(end, zone)
    overrides: defaultdict[str, list[Event]] = defaultdict(list)
    for event in events:
        if event.recurrence_id is not None:
            overrides[event.uid].append(event)

    found: list[tuple[datetime, datetime, Occurrence]] = []

    def add(event: Event, local: datetime) -> None:
        own = event.zone or zone
        begins = _to_utc(local, own)
        ends = _to_utc(local + (event.end - event.start), own)
        # An event without duration sits at its start, which must be inside the range.
        if begins < range_end and (ends > range_start or begins == ends == range_start):
            shown = Occurrence(event, _to_local(begins, zone), _to_local(ends, zone))
            found.append((begins, ends, shown))

    deadline = time.monotonic() + MAX_EXPAND_S
    margin = timedelta(days=1)  # for offsets and daylight saving; add() checks the instants
    for event in events:
        if event.cancelled:
            continue
        if event.rrule is None or event.recurrence_id is not None:
            add(event, event.start)
            continue
        if time.monotonic() > deadline:
            raise IcsError("The repeating events take too long to work out")
        replaced = [o.recurrence_id for o in overrides[event.uid] if o.recurrence_id]
        hidden = {_local_in(m, event.zone, all_day=event.all_day) for m in [*event.exdates, *replaced]}
        own = event.zone or zone
        first = _to_local(range_start, own) - (event.end - event.start) - margin
        for local in _starts(event, hidden, first, _to_local(range_end, own) + margin):
            add(event, local)
    found.sort(key=lambda f: (f[0], f[1], f[2].event.title))
    return [occurrence for _, _, occurrence in found[:MAX_EVENTS]]
