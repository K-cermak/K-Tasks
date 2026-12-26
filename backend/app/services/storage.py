"""Storage quotas (SPEC 7, Storage quotas): what a user stores, and how much they may."""

from sqlalchemy import Text, cast, func, select
from sqlalchemy.orm import Session

from app.models import Blob, Block, Dataset, Item, Option, Page, Property, Setting, User
from app.schemas.account import StorageStatus

DEFAULT_LIMIT_KEY = "default_storage_limit_bytes"
UNLIMITED = -1


def used_bytes(db: Session, user: User) -> int:
    """The text of the user's data, trash included, plus each stored blob once (SPEC 9)."""
    texts = [
        func.length(Item.title) + func.length(cast(Item.body, Text)) + func.length(cast(Item.values, Text)),
        func.length(Dataset.name),
        func.length(Property.name),
        func.length(Option.name),
        func.length(Page.name),
        func.length(Block.text)
        + func.length(cast(Block.body, Text))
        + func.length(Block.title)
        + func.length(Block.caption)
        + func.length(Block.url),
    ]
    total = 0
    for model, expression in zip((Item, Dataset, Property, Option, Page, Block), texts, strict=True):
        total += int(
            db.scalar(
                select(func.coalesce(func.sum(expression), 0)).where(
                    model.user_id == user.id, model.deleted.is_(False)
                )
            )
            or 0
        )
    blobs = db.scalar(select(func.coalesce(func.sum(Blob.size), 0)).where(Blob.user_id == user.id))
    return total + int(blobs or 0)


def default_limit(db: Session) -> int | None:
    """The instance default in bytes; None when unlimited."""
    row = db.get(Setting, DEFAULT_LIMIT_KEY)
    return int(row.value) if row is not None and row.value else None


def set_default_limit(db: Session, limit: int | None) -> None:
    db.merge(Setting(key=DEFAULT_LIMIT_KEY, value="" if limit is None else str(limit)))


def effective_limit(db: Session, user: User) -> int | None:
    """The limit in bytes that applies to the user; None when unlimited. Admins never have one."""
    if user.is_admin or user.storage_limit_bytes == UNLIMITED:
        return None
    if user.storage_limit_bytes is None:
        return default_limit(db)
    return user.storage_limit_bytes


def status(db: Session, user: User) -> StorageStatus:
    used = used_bytes(db, user)
    limit = effective_limit(db, user)
    return StorageStatus(used_bytes=used, limit_bytes=limit, full=limit is not None and used >= limit)
