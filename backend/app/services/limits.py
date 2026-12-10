"""Instance limits an admin sets in the administration (SPEC 3): trash retention, upload sizes and
file types, sessions."""

from sqlalchemy.orm import Session

from app.models import Setting

TRASH_RETENTION_DAYS = "trash_retention_days"
MAX_IMAGE_MB = "max_image_mb"
MAX_FILE_MB = "max_file_mb"
FILE_TYPES = "file_types"
SESSION_DAYS = "session_days"

DEFAULTS = {TRASH_RETENTION_DAYS: 7, MAX_IMAGE_MB: 10, MAX_FILE_MB: 25, SESSION_DAYS: 180}
DEFAULT_FILE_TYPES = [
    *("pdf", "txt", "md", "csv", "rtf", "odt", "ods", "odp", "doc", "docx"),
    *("xls", "xlsx", "ppt", "pptx", "epub", "zip"),
]


def _get(db: Session, key: str) -> int:
    row = db.get(Setting, key)
    return int(row.value) if row is not None else DEFAULTS[key]


def set_value(db: Session, key: str, value: int) -> None:
    db.merge(Setting(key=key, value=str(value)))


def trash_retention_days(db: Session) -> int:
    """0 keeps items, datasets and pages in the trash until they are deleted by hand."""
    return _get(db, TRASH_RETENTION_DAYS)


def max_image_mb(db: Session) -> int:
    return _get(db, MAX_IMAGE_MB)


def max_file_mb(db: Session) -> int:
    return _get(db, MAX_FILE_MB)


def file_types(db: Session) -> list[str]:
    """Extensions of files other than images that may be attached; empty allows none."""
    row = db.get(Setting, FILE_TYPES)
    if row is None:
        return DEFAULT_FILE_TYPES
    return row.value.split(",") if row.value else []


def set_file_types(db: Session, extensions: list[str]) -> None:
    db.merge(Setting(key=FILE_TYPES, value=",".join(dict.fromkeys(extensions))))


def session_days(db: Session) -> int:
    return _get(db, SESSION_DAYS)
