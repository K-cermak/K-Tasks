from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.api.deps import CurrentAuth
from app.db import DbSession
from app.errors import ForbiddenError
from app.schemas.calendar import CalendarEvents, CalendarRequest
from app.services import instance
from app.services.calendars import CalendarClient

router = APIRouter(prefix="/calendar", tags=["calendar"])


def get_calendar_client(request: Request) -> CalendarClient:
    return request.app.state.calendars


Client = Annotated[CalendarClient, Depends(get_calendar_client)]


# POST, because the address of a private calendar is a secret and query strings end up in logs.
@router.post("/events")
def get_calendar_events(
    body: CalendarRequest, auth: CurrentAuth, db: DbSession, client: Client
) -> CalendarEvents:
    if not instance.calendar_blocks_enabled(db):
        raise ForbiddenError("calendar_disabled", "Calendar blocks are turned off")
    zone = auth.user.timezone
    # A slow calendar must not hold a database connection meanwhile.
    db.rollback()
    return client.events(body.url, zone)
