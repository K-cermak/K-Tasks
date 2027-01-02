"""Calendar blocks: .ics files read into the events of the next days, fetched safely (SPEC 7.13)."""

import socket
import threading
from collections.abc import Iterator
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.errors import AppError
from app.services import calendars, ics
from app.services.calendars import CalendarClient

DATA = Path(__file__).parent / "data" / "ics"


def _expand(name: str, start: datetime, days: int, zone: str = "Europe/Prague") -> list[tuple[str, str]]:
    events = ics.parse((DATA / name).read_bytes(), zone)
    found = ics.expand(events, start, start + timedelta(days=days), zone)
    return [(o.event.title, o.start.isoformat(timespec="minutes")) for o in found]


def _calendar(*events: str) -> bytes:
    body = "".join(f"BEGIN:VEVENT\n{event}\nEND:VEVENT\n" for event in events)
    return f"BEGIN:VCALENDAR\nVERSION:2.0\n{body}END:VCALENDAR\n".replace("\n", "\r\n").encode()


# Reading and expanding


def test_a_series_keeps_its_time_its_exceptions_and_its_end() -> None:
    assert _expand("google.ics", datetime(2026, 11, 1), 61) == [
        ("Swimming lessons", "2026-11-02T18:00"),
        ("Swimming lessons", "2026-11-09T18:00"),
        # 16 November is left out and 23 November moved.
        ("Swimming lessons (moved)", "2026-11-24T17:00"),
        ("Swimming lessons", "2026-11-30T18:00"),
        ("Zubař", "2026-12-01T09:00"),
        ("Swimming lessons", "2026-12-07T18:00"),
        ("Swimming lessons", "2026-12-14T18:00"),
    ]


def test_windows_zones_and_cancelled_occurrences_are_understood() -> None:
    assert _expand("outlook.ics", datetime(2026, 11, 20), 10) == [
        ("Daily stand-up", "2026-11-23T08:00"),
        ("Daily stand-up", "2026-11-24T08:00"),
        ("Daily stand-up", "2026-11-27T08:00"),
    ]


def test_times_come_in_the_zone_of_the_reader() -> None:
    expected = [
        ("Quarterly planning", "2026-11-23T15:00"),
        ("Lunch with Ana", "2026-11-25T12:00"),
        ("Christmas break", "2026-12-24T00:00"),
    ]
    assert _expand("apple.ics", datetime(2026, 11, 20), 40) == expected
    # Days and floating times are the same everywhere.
    assert _expand("apple.ics", datetime(2026, 11, 20), 40, "America/New_York") == [
        ("Quarterly planning", "2026-11-23T09:00"),
        *expected[1:],
    ]


def test_only_what_touches_the_range_is_in_it() -> None:
    assert _expand("apple.ics", datetime(2026, 12, 26), 7) == [("Christmas break", "2026-12-24T00:00")]
    assert _expand("apple.ics", datetime(2026, 12, 27), 7) == []
    assert _expand("apple.ics", datetime(2026, 12, 20), 4) == []


def test_one_broken_event_does_not_hide_the_others() -> None:
    data = _calendar(
        "UID:1\nSUMMARY:No start",
        "UID:2\nSUMMARY:Hourly\nDTSTART:20270104T080000\nRRULE:FREQ=HOURLY",
        "UID:3\nSUMMARY:Backwards\nDTSTART:20270104T080000\nDTEND:20270103T080000",
        "UID:4\nSUMMARY:Cancelled\nDTSTART:20270104T080000\nSTATUS:CANCELLED",
        "UID:5\nSUMMARY:Fine\nDTSTART:20270104T080000\nDURATION:PT1H",
    )
    found = ics.expand(ics.parse(data, "UTC"), datetime(2027, 1, 4), datetime(2027, 1, 5), "UTC")
    assert [(o.event.title, o.end) for o in found] == [("Fine", datetime(2027, 1, 4, 9))]


def test_tags_come_from_one_property_or_several() -> None:
    data = _calendar(
        "UID:1\nDTSTART:20270104T080000\nCATEGORIES:School, Exams\\, oral ,,School\nCATEGORIES:Brno",
        "UID:2\nDTSTART:20270104T080000\nCATEGORIES:",
        "UID:3\nDTSTART:20270104T080000\nCATEGORIES:" + ",".join(f"T{i}" for i in range(50)),
    )
    first, second, third = ics.parse(data, "UTC")
    assert first.tags == ["School", "Exams, oral", "Brno"]
    assert second.tags == []
    assert len(third.tags) == ics.MAX_TAGS


def test_a_series_shifts_with_the_clocks_of_its_own_zone() -> None:
    data = _calendar(
        "UID:1\nSUMMARY:Call\nDTSTART;TZID=America/New_York:20270308T090000\nRRULE:FREQ=WEEKLY;COUNT=3"
    )
    found = ics.expand(ics.parse(data, "UTC"), datetime(2027, 3, 1), datetime(2027, 4, 1), "Europe/Prague")
    # New York changes its clocks on 14 March, Prague on 28 March.
    assert [o.start.hour for o in found] == [15, 14, 14]


def test_what_is_not_a_calendar_is_refused() -> None:
    for data in (b"<!doctype html><title>Sign in</title>", b"", b"\xff\xfe\x00"):
        with pytest.raises(ics.IcsError):
            ics.parse(data, "UTC")


# Fetching


class Feed:
    def __init__(self) -> None:
        self.body = b""
        self.status = 200
        self.redirect_to: str | None = None
        self.hosts: list[str] = []
        self.url = ""


@pytest.fixture
def feed() -> Iterator[Feed]:
    state = Feed()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            state.hosts.append(self.headers["Host"])
            if state.redirect_to and self.path == "/redirect":
                self.send_response(302)
                self.send_header("Location", state.redirect_to)
                self.end_headers()
                return
            self.send_response(state.status)
            self.end_headers()
            self.wfile.write(state.body)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    state.url = f"http://127.0.0.1:{server.server_address[1]}"
    yield state
    server.shutdown()
    server.server_close()


def _ask(client: TestClient, url: str) -> tuple[int, Any]:
    response = client.post("/api/v1/calendar/events", json={"url": url})
    return response.status_code, response.json()


def test_the_events_come_in_the_time_zone_of_the_user_and_are_kept(
    app: FastAPI, admin: TestClient, feed: Feed
) -> None:
    app.state.calendars = CalendarClient(allow_private=True)
    admin.patch("/api/v1/me", json={"timezone": "Europe/Prague"})
    today = datetime.now(ZoneInfo("Europe/Prague"))
    tomorrow = today + timedelta(days=1)
    feed.body = _calendar(
        f"UID:1\nSUMMARY:Trip\nDTSTART;VALUE=DATE:{today:%Y%m%d}",
        f"UID:2\nSUMMARY:Dentist\nLOCATION:Main Street 5\nDESCRIPTION:Floor 2\nCATEGORIES:Health,Kids\n"
        f"DTSTART;TZID=Europe/Prague:{tomorrow:%Y%m%d}T093000\nDURATION:PT45M",
        f"UID:3\nSUMMARY:Last year\nDTSTART;VALUE=DATE:{today - timedelta(days=365):%Y%m%d}",
    )
    status, body = _ask(admin, f"{feed.url}/a.ics")
    assert status == 200
    assert body["fetched_at"] > 0
    assert body["events"] == [
        {
            "title": "Trip",
            "location": "",
            "description": "",
            "tags": [],
            "all_day": True,
            "start": f"{today:%Y-%m-%d}T00:00",
            "end": f"{tomorrow:%Y-%m-%d}T00:00",
        },
        {
            "title": "Dentist",
            "location": "Main Street 5",
            "description": "Floor 2",
            "tags": ["Health", "Kids"],
            "all_day": False,
            "start": f"{tomorrow:%Y-%m-%d}T09:30",
            "end": f"{tomorrow:%Y-%m-%d}T10:15",
        },
    ]
    assert _ask(admin, f"{feed.url}/a.ics")[1] == body
    assert len(feed.hosts) == 1


def test_why_a_calendar_cannot_be_shown(app: FastAPI, admin: TestClient, feed: Feed) -> None:
    status, body = _ask(admin, f"{feed.url}/a.ics")
    assert (status, body["code"]) == (422, "calendar_private")
    assert feed.hosts == []
    app.state.calendars = CalendarClient(allow_private=True)
    feed.body = b"<!doctype html>"
    assert _ask(admin, f"{feed.url}/a.ics")[1]["code"] == "calendar_invalid"
    feed.status = 404
    assert _ask(admin, f"{feed.url}/a.ics")[1]["code"] == "calendar_unavailable"
    feed.redirect_to = "file:///etc/passwd"
    assert _ask(admin, f"{feed.url}/redirect")[1]["code"] == "calendar_unavailable"
    assert _ask(admin, "file:///etc/passwd")[0] == 422


def test_an_admin_can_turn_calendar_blocks_off(admin: TestClient) -> None:
    assert admin.get("/api/v1/config").json()["calendar_blocks_enabled"] is True
    changed = admin.patch("/api/v1/admin/settings", json={"calendar_blocks_enabled": False}).json()
    assert changed["calendar_blocks_enabled"] is False
    assert changed["weather_blocks_enabled"] is True
    assert admin.get("/api/v1/config").json()["calendar_blocks_enabled"] is False
    status, body = _ask(admin, "https://example.com/a.ics")
    assert (status, body["code"]) == (403, "calendar_disabled")


def test_calendars_need_a_signed_in_user(admin: TestClient, app: FastAPI) -> None:
    del admin
    assert _ask(TestClient(app), "https://example.com/a.ics")[0] == 401


# Server-side request forgery


def _fake_dns(monkeypatch: pytest.MonkeyPatch, addresses: dict[str, str]) -> None:
    def lookup(host: str, port: int, *_args: Any, **_kwargs: Any) -> Any:
        address = addresses.get(host, host)
        family = socket.AF_INET6 if ":" in address else socket.AF_INET
        return [(family, socket.SOCK_STREAM, 6, "", (address, port))]

    monkeypatch.setattr(calendars.socket, "getaddrinfo", lookup)


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.1.2.3",
        "192.168.1.10",
        "172.20.0.5",
        "169.254.169.254",
        "100.100.1.1",
        "::1",
        "fe80::1",
        "fd00::1",
        "::ffff:127.0.0.1",
        "0.0.0.0",  # noqa: S104 - an address to refuse, not one to bind
    ],
)
def test_internal_addresses_are_refused(monkeypatch: pytest.MonkeyPatch, address: str) -> None:
    _fake_dns(monkeypatch, {"evil.example": address})
    with pytest.raises(calendars.CalendarPrivateError):
        calendars.fetch("http://evil.example/feed.ics", allow_private=False)


def test_redirects_are_checked_at_every_hop(monkeypatch: pytest.MonkeyPatch, feed: Feed) -> None:
    port = feed.url.rsplit(":", 1)[1]
    # A host that looks public (really the loopback test server, let through for this test)
    # redirects to the metadata address of a cloud provider, which must be refused.
    _fake_dns(monkeypatch, {"public.example": "127.0.0.1", "metadata.example": "169.254.169.254"})

    def allowed(address: object) -> bool:
        return str(address) != "169.254.169.254"

    monkeypatch.setattr(calendars, "_allowed", allowed)
    feed.redirect_to = f"http://metadata.example:{port}/latest"
    with pytest.raises(calendars.CalendarPrivateError):
        calendars.fetch(f"http://public.example:{port}/redirect", allow_private=False)
    assert feed.hosts == [f"public.example:{port}"]


def test_large_files_are_cut_off(monkeypatch: pytest.MonkeyPatch, feed: Feed) -> None:
    monkeypatch.setattr(calendars, "MAX_BYTES", 1000)
    feed.body = b"X" * 5000
    with pytest.raises(AppError) as caught:
        calendars.fetch(f"{feed.url}/big.ics", allow_private=True)
    assert caught.value.code == "calendar_unavailable"
