from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Attachment, Block, Column, Dataset, Item, Option, Page, Property, Row, User
from app.models.sync import Synced
from app.schemas.sync import (
    MAX_PULL_WINDOW,
    AttachmentRow,
    BlockRow,
    Changes,
    ColumnRow,
    DatasetRow,
    ItemRow,
    OptionRow,
    PageRow,
    PropertyRow,
    PullResponse,
    RowRow,
)

# The lists of a pull (SPEC 5.1), each with its table and the shape of its rows.
TABLES: tuple[tuple[str, type[Synced], type[BaseModel]], ...] = (
    ("datasets", Dataset, DatasetRow),
    ("properties", Property, PropertyRow),
    ("options", Option, OptionRow),
    ("items", Item, ItemRow),
    ("attachments", Attachment, AttachmentRow),
    ("pages", Page, PageRow),
    ("rows", Row, RowRow),
    ("columns", Column, ColumnRow),
    ("blocks", Block, BlockRow),
)


def pull(db: Session, user: User, since: int) -> PullResponse:
    """Every row changed after the cursor, in a window of at most 1000 counter values (SPEC 5).

    The counter is dense per user, so the window bounds the response without sorting across tables.
    Everything is read in one transaction, so the window is a consistent snapshot.
    """
    current = user.seq
    upper = min(since + MAX_PULL_WINDOW, current)
    lists: dict[str, list[Any]] = {}
    for key, model, shape in TABLES:
        rows = db.scalars(
            select(model).where(model.user_id == user.id, model.seq > since, model.seq <= upper)
        )
        lists[key] = [shape.model_validate({f: getattr(r, f) for f in shape.model_fields}) for r in rows]
    # A cursor ahead of the server (a restored backup) gets the current counter; the client resyncs.
    return PullResponse(
        seq=max(upper, 0) if since <= current else current,
        has_more=upper < current,
        changes=Changes(**lists),
    )
