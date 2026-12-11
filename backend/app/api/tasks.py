from typing import Annotated

from fastapi import APIRouter, Query, Request, status

from app.api.deps import ApiAuth, CurrentApiAuth
from app.db import DbSession
from app.models import User
from app.schemas.tasks_api import ApiDataset, ApiItem, ApiItemCreate, ApiItemList, ApiItemPatch
from app.services import tasks_api
from app.services.events import EventHub

router = APIRouter(tags=["datasets"])

DATE = r"^\d{4}-\d{2}-\d{2}$"


def _device(auth: ApiAuth) -> str:
    return f"token:{auth.token.id}" if auth.token else "api"


def _announce(request: Request, user: User) -> None:
    hub: EventHub = request.app.state.events
    hub.publish(user.id, user.seq)


@router.get("/datasets")
def list_datasets(auth: CurrentApiAuth, db: DbSession) -> list[ApiDataset]:
    """The datasets, without templates, with their properties and options. Needs the read scope."""
    return tasks_api.list_datasets(db, auth.user)


@router.get("/datasets/{dataset_id}/items")
def list_items(
    dataset_id: str,
    auth: CurrentApiAuth,
    db: DbSession,
    done: bool | None = None,
    starred: bool | None = None,
    q: Annotated[str | None, Query(max_length=200, description="Words that must all appear")] = None,
    due_before: Annotated[str | None, Query(pattern=DATE, description="Due on or before this day")] = None,
    due_after: Annotated[str | None, Query(pattern=DATE, description="Due on or after this day")] = None,
    parent: Annotated[
        str | None, Query(max_length=36, description="The subtasks of this item; top-level items without")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ApiItemList:
    """Items that are not in the trash, in the dataset's own order. Needs the read scope."""
    return tasks_api.list_items(
        db,
        auth.user,
        dataset_id,
        done=done,
        starred=starred,
        q=q,
        due_before=due_before,
        due_after=due_after,
        parent=parent,
        limit=limit,
        offset=offset,
    )


@router.post("/datasets/{dataset_id}/items", status_code=status.HTTP_201_CREATED)
def create_item(
    dataset_id: str, body: ApiItemCreate, request: Request, auth: CurrentApiAuth, db: DbSession
) -> ApiItem:
    """Adds an item at the end of the dataset, or of its parent's subtasks. Needs the write scope."""
    item = tasks_api.create_item(db, auth.user, _device(auth), dataset_id, body)
    _announce(request, auth.user)
    return item


@router.get("/items/{item_id}")
def get_item(item_id: str, auth: CurrentApiAuth, db: DbSession) -> ApiItem:
    return tasks_api.get_item(db, auth.user, item_id)


@router.patch("/items/{item_id}")
def update_item(
    item_id: str, body: ApiItemPatch, request: Request, auth: CurrentApiAuth, db: DbSession
) -> ApiItem:
    item = tasks_api.update_item(db, auth.user, _device(auth), item_id, body)
    _announce(request, auth.user)
    return item


@router.delete("/items/{item_id}")
def trash_item(item_id: str, request: Request, auth: CurrentApiAuth, db: DbSession) -> ApiItem:
    """Moves the item to the trash, from where it is purged after the trash period."""
    item = tasks_api.trash_item(db, auth.user, _device(auth), item_id)
    _announce(request, auth.user)
    return item
