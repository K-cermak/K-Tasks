"""The weather of weather blocks, asked from Open-Meteo by the server (SPEC 7.11)."""

import logging
import threading
import time
from typing import Any, cast

import httpx2

from app.errors import AppError
from app.schemas.weather import CurrentWeather, Weather, WeatherDay, WeatherPlace

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
WEATHER_TTL_S = 30 * 60
PLACES_TTL_S = 24 * 60 * 60
_MAX_ENTRIES = 2000


class WeatherUnavailableError(AppError):
    def __init__(self) -> None:
        super().__init__(502, "weather_unavailable", "The weather service cannot be reached")


class _Cache[K, V]:
    """Answers kept in memory: the app is one process, and a restart only costs a fresh request."""

    def __init__(self, ttl: float) -> None:
        self._ttl = ttl
        self._entries: dict[K, tuple[float, V]] = {}
        self._lock = threading.Lock()

    def get(self, key: K) -> V | None:
        with self._lock:
            entry = self._entries.get(key)
            return entry[1] if entry and entry[0] > time.monotonic() else None

    def put(self, key: K, value: V) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._entries) >= _MAX_ENTRIES:
                self._entries = {k: e for k, e in self._entries.items() if e[0] > now}
                if len(self._entries) >= _MAX_ENTRIES:
                    self._entries.clear()
            self._entries[key] = (now + self._ttl, value)


class WeatherClient:
    """Holds the HTTP transport (replaced in tests) and the caches."""

    def __init__(self, transport: httpx2.BaseTransport | None = None) -> None:
        self.transport = transport
        self._weather = _Cache[tuple[float, float], Weather](WEATHER_TTL_S)
        self._places = _Cache[tuple[str, str], list[WeatherPlace]](PLACES_TTL_S)

    def _get(self, url: str, params: dict[str, str | int | float]) -> dict[str, Any]:
        try:
            with httpx2.Client(transport=self.transport, timeout=10) as client:
                response = client.get(url, params=params)
            body = response.json() if response.status_code == 200 else None
        except httpx2.HTTPError, ValueError:
            body = None
        if not isinstance(body, dict):
            logger.warning("Open-Meteo could not be reached")
            raise WeatherUnavailableError()
        return cast(dict[str, Any], body)

    def weather(self, lat: float, lon: float) -> Weather:
        # Rounded to about a kilometre, so blocks of one town share an answer.
        key = (round(lat, 2), round(lon, 2))
        cached = self._weather.get(key)
        if cached:
            return cached
        body = self._get(
            FORECAST_URL,
            {
                "latitude": key[0],
                "longitude": key[1],
                "current": "temperature_2m,apparent_temperature,weather_code,is_day",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min",
                "timezone": "auto",
                "forecast_days": 6,
            },
        )
        try:
            current = body["current"]
            daily = body["daily"]
            result = Weather(
                current=CurrentWeather(
                    temperature=current["temperature_2m"],
                    apparent=current["apparent_temperature"],
                    code=current["weather_code"],
                    is_day=bool(current["is_day"]),
                ),
                days=[
                    WeatherDay(date=date, code=code, low=low, high=high)
                    for date, code, low, high in zip(
                        daily["time"],
                        daily["weather_code"],
                        daily["temperature_2m_min"],
                        daily["temperature_2m_max"],
                        strict=True,
                    )
                ],
                fetched_at=int(time.time() * 1000),
            )
        except (KeyError, TypeError, ValueError) as exc:
            logger.warning("Open-Meteo sent an unexpected answer: %s", exc)
            raise WeatherUnavailableError() from None
        self._weather.put(key, result)
        return result

    def places(self, query: str, language: str) -> list[WeatherPlace]:
        key = (" ".join(query.lower().split()), language)
        cached = self._places.get(key)
        if cached is not None:
            return cached
        body = self._get(GEOCODING_URL, {"name": key[0], "count": 8, "language": language, "format": "json"})
        found: list[WeatherPlace] = []
        for raw in cast(list[dict[str, Any]], body.get("results") or []):
            try:
                region = ", ".join(str(raw[k]) for k in ("admin1", "country") if raw.get(k))
                found.append(
                    WeatherPlace(name=raw["name"], region=region, lat=raw["latitude"], lon=raw["longitude"])
                )
            except KeyError, TypeError, ValueError:
                continue
        self._places.put(key, found)
        return found
