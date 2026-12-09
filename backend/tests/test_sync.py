import asyncio
import threading
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import Database
from app.main import run_maintenance
from app.models import AppliedOp, AuthSession, Invite
from app.services.clock import DAY_MS
from app.services.events import EventHub
from tests.conftest import FakeClock, invite_url
from tests.sync_helpers import Device, new_id


def test_pull_needs_a_session(client: TestClient) -> None:
    assert client.get("/api/v1/sync/pull").status_code == 401
    assert client.post("/api/v1/sync/push", json={"device_id": "x", "ops": []}).status_code == 401
    assert client.get("/api/v1/sync/events").status_code == 401


def test_a_new_account_pulls_nothing(device: Device) -> None:
    body = device.client.get("/api/v1/sync/pull", params={"since": 0}).json()
    assert body == {"seq": 0, "has_more": False, "changes": {}}


def test_a_cursor_ahead_of_the_server_gets_the_current_counter(device: Device) -> None:
    body = device.client.get("/api/v1/sync/pull", params={"since": 500}).json()
    assert body["seq"] == 0
    assert body["has_more"] is False


def test_unknown_entities_are_rejected_once(device: Device) -> None:
    op = device.op("note", new_id(), {"title": "x"}, base_seq=0)
    assert device.push(op) == ["rejected:unknown_entity"]
    # A retried push is answered from the record, not applied again.
    assert device.push(op) == ["rejected:unknown_entity"]
    assert device.push_raw(op)["seq"] == 0


def test_nightly_cleanup(app: FastAPI, admin: TestClient, device: Device, fake_clock: FakeClock) -> None:
    invite_url(admin)
    device.push(device.op("note", new_id(), base_seq=0))
    db: Database = app.state.db
    with db.reader() as session:
        assert session.query(AuthSession).count() == 1
        assert session.query(Invite).count() == 1
        assert session.query(AppliedOp).count() == 1
    fake_clock.advance(200 * DAY_MS)
    run_maintenance(app, clean_up=True)
    with db.reader() as session:
        assert session.query(AuthSession).count() == 0
        assert session.query(Invite).count() == 0
        assert session.query(AppliedOp).count() == 0


def test_event_hub_coalesces_and_closes() -> None:
    async def scenario() -> None:
        hub = EventHub()
        listener = hub.subscribe("u1")
        other = hub.subscribe("u2")
        thread = threading.Thread(target=lambda: [hub.publish("u1", s) for s in (3, 5, 4)])
        thread.start()
        thread.join()
        await asyncio.wait_for(listener.wake.wait(), 1)
        assert listener.seq == 5
        assert not other.wake.is_set()
        hub.close()
        await asyncio.wait_for(other.wake.wait(), 1)
        hub.unsubscribe(listener)
        assert hub.count("u1") == 0

    asyncio.run(scenario())


def _read_event(lines: Any) -> str:
    """The data of the next `change` event, skipping heartbeats."""
    for line in lines:
        if line.startswith("data: "):
            return line.removeprefix("data: ")
    raise AssertionError("stream ended")


def test_event_stream_announces_changes(app: FastAPI, device: Device) -> None:
    app.state.sse_heartbeat_s = 0.05
    user_id = device.client.get("/api/v1/me").json()["id"]
    with device.client.stream("GET", "/api/v1/sync/events") as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["x-accel-buffering"] == "no"
        lines = response.iter_lines()
        assert _read_event(lines) == "0"
        app.state.events.publish(user_id, 2)
        assert _read_event(lines) == "2"


def test_event_stream_ends_when_the_session_is_revoked(
    app: FastAPI, device: Device, second_device: Device
) -> None:
    app.state.sse_heartbeat_s = 0.05
    with device.client.stream("GET", "/api/v1/sync/events") as response:
        lines = response.iter_lines()
        _read_event(lines)
        assert second_device.client.delete("/api/v1/me/sessions").status_code == 204
        with pytest.raises(AssertionError, match="stream ended"):
            _read_event(lines)
