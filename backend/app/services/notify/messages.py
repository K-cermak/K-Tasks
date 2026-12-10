"""The words of push notifications and e-mails, in the recipient's language (SPEC 10)."""

from datetime import date, datetime

from app.i18n import message_locale, t
from app.models import User

WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]


def format_time(user: User, local: datetime) -> str:
    if user.time_format == "12h":
        locale = message_locale(user)
        return t(
            locale,
            "time.twelve",
            hour=local.hour % 12 or 12,
            minute=f"{local.minute:02d}",
            half=t(locale, "time.am" if local.hour < 12 else "time.pm"),
        )
    return f"{local.hour:02d}:{local.minute:02d}"


def format_day(user: User, day: date) -> str:
    locale = message_locale(user)
    return t(
        locale,
        "date.day",
        weekday=t(locale, f"date.weekday.{WEEKDAYS[day.weekday()]}"),
        day=day.day,
        month=t(locale, f"date.month.{MONTHS[day.month - 1]}"),
    )


def when(user: User, due: str) -> str:
    """ "Mon 23 Nov, 09:00", or just the day for a date-only due value. Due values are floating,
    already in the user's own time, so nothing is converted."""
    if "T" not in due:
        return format_day(user, date.fromisoformat(due))
    local = datetime.fromisoformat(due)
    return t(
        message_locale(user),
        "date.day_time",
        day=format_day(user, local.date()),
        time=format_time(user, local),
    )


def title(user: User, text: str) -> str:
    return text or t(message_locale(user), "item.untitled")


def reminder_body(user: User, due: str, dataset_name: str) -> str:
    return f"{when(user, due)} · {dataset_name}"
