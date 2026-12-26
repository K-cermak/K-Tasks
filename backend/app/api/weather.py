from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import CurrentAuth
from app.db import DbSession
from app.errors import ForbiddenError
from app.schemas.weather import Weather, WeatherPlace
from app.services import instance
from app.services.weather import WeatherClient

router = APIRouter(prefix="/weather", tags=["weather"])


def get_weather_client(request: Request) -> WeatherClient:
    return request.app.state.weather


Client = Annotated[WeatherClient, Depends(get_weather_client)]


def _require_enabled(db: DbSession) -> None:
    if not instance.weather_blocks_enabled(db):
        raise ForbiddenError("weather_disabled", "Weather blocks are turned off")


@router.get("")
def get_weather(
    lat: Annotated[float, Query(ge=-90, le=90)],
    lon: Annotated[float, Query(ge=-180, le=180)],
    _auth: CurrentAuth,
    db: DbSession,
    client: Client,
) -> Weather:
    _require_enabled(db)
    return client.weather(lat, lon)


@router.get("/places")
def find_places(
    q: Annotated[str, Query(min_length=2, max_length=100)],
    _auth: CurrentAuth,
    db: DbSession,
    client: Client,
    lang: Annotated[str, Query(pattern=r"^[a-z]{2,3}$")] = "en",
) -> list[WeatherPlace]:
    _require_enabled(db)
    return client.places(q, lang)
