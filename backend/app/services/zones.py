"""Time zones by IANA name (SPEC 10)."""

from zoneinfo import available_timezones

from app.errors import InvalidInputError

ZONES = frozenset(available_timezones()) | {"UTC"}


def check_zone(name: str) -> str:
    if name not in ZONES:
        raise InvalidInputError("invalid_timezone", f"{name!r} is not a known time zone")
    return name
