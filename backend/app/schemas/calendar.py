from pydantic import BaseModel, Field

from app.schemas.sync import HttpUrl


class CalendarRequest(BaseModel):
    url: HttpUrl = Field(description="Address of an iCalendar (.ics) file")


class CalendarEvent(BaseModel):
    title: str
    location: str
    description: str
    tags: list[str] = Field(description="The names in CATEGORIES, at most 20")
    all_day: bool
    start: str = Field(description="YYYY-MM-DDTHH:MM in the user's time zone")
    end: str = Field(description="As start; not part of the event any more")


class CalendarEvents(BaseModel):
    events: list[CalendarEvent] = Field(description="From today on, for at least 30 days")
    fetched_at: int = Field(description="When the server asked for the calendar, in ms")
