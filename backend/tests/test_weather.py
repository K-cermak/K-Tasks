"""Weather blocks: the server asks Open-Meteo, faked here, and keeps the answers (SPEC 7.11)."""

from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

FORECAST = {
    "current": {"temperature_2m": 3.4, "apparent_temperature": -0.8, "weather_code": 61, "is_day": 1},
    "daily": {
        "time": [f"2026-12-{day}" for day in range(26, 32)],
        "weather_code": [61, 3, 0, 71, 45, 95],
        "temperature_2m_min": [-1.0, -2.5, -4.0, -3.0, 0.0, 1.5],
        "temperature_2m_max": [4.0, 2.0, 1.0, 0.5, 3.0, 6.0],
    },
}
GEOCODING = {
    "results": [
        {
            "name": "Brno",
            "latitude": 49.19522,
            "longitude": 16.60796,
            "admin1": "South Moravian",
            "country": "Czechia",
        },
        {"name": "Brno", "latitude": 48.5, "longitude": 17.2, "country": "Slovakia"},
        {"name": "Broken"},
    ]
}


class FakeOpenMeteo:
    def __init__(self) -> None:
        self.requests: list[tuple[str, dict[str, str]]] = []
        self.down = False

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        url = urlsplit(str(request.url))
        query = {key: values[0] for key, values in parse_qs(url.query).items()}
        self.requests.append((url.netloc, query))
        if self.down:
            return httpx2.Response(503)
        if url.netloc == "geocoding-api.open-meteo.com":
            return httpx2.Response(200, json=GEOCODING if query["name"] == "brno" else {})
        return httpx2.Response(200, json=FORECAST)


@pytest.fixture
def meteo(app: FastAPI, client: TestClient) -> FakeOpenMeteo:
    fake = FakeOpenMeteo()
    app.state.weather.transport = httpx2.MockTransport(fake.handle)
    return fake


def test_the_weather_comes_in_celsius_with_six_days(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    body = admin.get("/api/v1/weather", params={"lat": 49.19522, "lon": 16.60796}).json()
    assert body["current"] == {"temperature": 3.4, "apparent": -0.8, "code": 61, "is_day": True}
    assert len(body["days"]) == 6
    assert body["days"][0] == {"date": "2026-12-26", "code": 61, "low": -1.0, "high": 4.0}
    assert body["fetched_at"] > 0
    host, query = meteo.requests[0]
    assert host == "api.open-meteo.com"
    # Only the place, rounded, goes out.
    assert (query["latitude"], query["longitude"]) == ("49.2", "16.61")
    assert query["forecast_days"] == "6"


def test_answers_are_kept_per_place(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    admin.get("/api/v1/weather", params={"lat": 49.19522, "lon": 16.60796})
    admin.get("/api/v1/weather", params={"lat": 49.1951, "lon": 16.6081})
    assert len(meteo.requests) == 1
    admin.get("/api/v1/weather", params={"lat": 50.08, "lon": 14.42})
    assert len(meteo.requests) == 2


def test_places_are_found_by_name(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    found = admin.get("/api/v1/weather/places", params={"q": " Brno ", "lang": "cs"}).json()
    assert found == [
        {"name": "Brno", "region": "South Moravian, Czechia", "lat": 49.19522, "lon": 16.60796},
        {"name": "Brno", "region": "Slovakia", "lat": 48.5, "lon": 17.2},
    ]
    assert meteo.requests[0][1]["language"] == "cs"
    assert admin.get("/api/v1/weather/places", params={"q": "BRNO", "lang": "cs"}).status_code == 200
    assert len(meteo.requests) == 1
    assert admin.get("/api/v1/weather/places", params={"q": "Nowhere"}).json() == []


def test_bad_queries_are_refused(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    for params in ({"lat": 91, "lon": 0}, {"lat": 0}, {"lat": "x", "lon": 0}):
        assert admin.get("/api/v1/weather", params=params).status_code == 422
    for params in ({"q": "B"}, {"q": "Brno", "lang": "cs-CZ&x=1"}, {"q": "x" * 101}):
        assert admin.get("/api/v1/weather/places", params=params).status_code == 422
    assert meteo.requests == []


def test_an_unreachable_service_is_a_502(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    meteo.down = True
    response = admin.get("/api/v1/weather", params={"lat": 1, "lon": 1})
    assert (response.status_code, response.json()["code"]) == (502, "weather_unavailable")
    assert admin.get("/api/v1/weather/places", params={"q": "Brno"}).status_code == 502


def test_an_unexpected_answer_is_a_502(app: FastAPI, admin: TestClient) -> None:
    app.state.weather.transport = httpx2.MockTransport(lambda _: httpx2.Response(200, json={"current": {}}))
    assert admin.get("/api/v1/weather", params={"lat": 1, "lon": 1}).status_code == 502


def test_only_signed_in_users_may_ask(app: FastAPI, admin: TestClient, meteo: FakeOpenMeteo) -> None:
    with TestClient(app) as anonymous:
        assert anonymous.get("/api/v1/weather", params={"lat": 1, "lon": 1}).status_code == 401
        assert anonymous.get("/api/v1/weather/places", params={"q": "Brno"}).status_code == 401
    assert meteo.requests == []


def test_an_admin_can_turn_weather_blocks_off(admin: TestClient, meteo: FakeOpenMeteo) -> None:
    assert admin.get("/api/v1/config").json()["weather_blocks_enabled"] is True
    changed: dict[str, Any] = admin.patch(
        "/api/v1/admin/settings", json={"weather_blocks_enabled": False}
    ).json()
    assert changed["weather_blocks_enabled"] is False
    assert admin.get("/api/v1/config").json()["weather_blocks_enabled"] is False
    response = admin.get("/api/v1/weather", params={"lat": 1, "lon": 1})
    assert (response.status_code, response.json()["code"]) == (403, "weather_disabled")
    assert admin.get("/api/v1/weather/places", params={"q": "Brno"}).status_code == 403
    assert meteo.requests == []
