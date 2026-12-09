import asyncio
import threading
from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import Database
from app.main import run_maintenance
from app.models import AppliedOp, AuthSession, Invite, Item
from app.services import maintenance, pull
from app.services.clock import DAY_MS
from app.services.events import EventHub
from tests.conftest import FakeClock, invite_url
from tests.sync_helpers import TABLES, Device, new_id

MINUTE = 60_000


def test_pull_needs_a_session(client: TestClient) -> None:
    assert client.get("/api/v1/sync/pull").status_code == 401
    assert client.post("/api/v1/sync/push", json={"device_id": "x", "ops": []}).status_code == 401
    assert client.get("/api/v1/sync/events").status_code == 401


def test_a_new_account_pulls_its_first_data(device: Device) -> None:
    device.pull()
    assert {t: len(device.live(t)) for t in TABLES} == {
        "datasets": 1,
        "properties": 2,
        "options": 0,
        "items": 0,
        "attachments": 0,
        "pages": 1,
        "rows": 1,
        "columns": 1,
        "blocks": 1,
    }


def test_pull_is_windowed(device: Device, monkeypatch: pytest.MonkeyPatch) -> None:
    dataset = device.dataset()
    start = device.push_raw()["seq"]
    monkeypatch.setattr(pull, "MAX_PULL_WINDOW", 3)
    ids = [device.new_item(dataset, str(n)) for n in range(7)]
    pages: list[dict[str, Any]] = []
    since = start
    while True:
        body = device.client.get("/api/v1/sync/pull", params={"since": since}).json()
        pages.append(body)
        since = body["seq"]
        if not body["has_more"]:
            break
    assert [len(p["changes"]["items"]) for p in pages] == [3, 3, 1]
    assert [p["seq"] for p in pages] == [start + 3, start + 6, start + 7]
    assert sorted(i["id"] for p in pages for i in p["changes"]["items"]) == sorted(ids)
    empty = device.client.get("/api/v1/sync/pull", params={"since": start + 7}).json()
    assert empty == {"seq": start + 7, "has_more": False, "changes": {t: [] for t in TABLES}}


def test_pull_returns_each_row_once_at_its_latest_version(device: Device) -> None:
    dataset = device.dataset()
    item = device.new_item(dataset, "v1")
    device.push(device.op("item", item, {"title": "v2"}, base_seq=0))
    device.push(device.op("item", item, {"title": "v3"}, base_seq=0))
    body = device.client.get("/api/v1/sync/pull", params={"since": 0}).json()
    assert [i["title"] for i in body["changes"]["items"]] == ["v3"]


def test_a_cursor_ahead_of_the_server_gets_the_current_counter(device: Device) -> None:
    current = device.push_raw()["seq"]
    body = device.client.get("/api/v1/sync/pull", params={"since": 500}).json()
    assert body["seq"] == current
    assert body["has_more"] is False


def test_users_cannot_read_or_write_each_others_rows(
    device: Device, make_user: Callable[..., TestClient]
) -> None:
    dataset = device.dataset("A's secret")
    item = device.new_item(dataset, "A's item")
    device.pull()
    intruder = Device(make_user("b@example.com"))
    intruder.pull()
    assert dataset not in intruder.rows["datasets"]
    assert item not in intruder.rows["items"]

    # B reusing A's IDs only ever reaches B's own rows.
    assert intruder.push(intruder.op("item", item, {"title": "Hacked"}, base_seq=99)) == [
        "rejected:missing_field"
    ]
    assert intruder.push(intruder.op("item", new_id(), {"dataset_id": dataset, "position": "a0"})) == [
        "rejected:invalid_parent"
    ]
    assert intruder.push(intruder.op("item", item, kind="purge")) == ["gone"]
    assert intruder.push(intruder.op("dataset", dataset, kind="purge")) == ["gone"]
    own = intruder.op("dataset", dataset, {"name": "B's own", "position": "a0"}, base_seq=0)
    assert intruder.sync(own) == ["applied"]

    device.pull()
    assert device.row("datasets", dataset)["name"] == "A's secret"
    assert intruder.row("datasets", dataset)["name"] == "B's own"
    assert device.item(item)["title"] == "A's item"


def test_counters_are_per_user(device: Device, make_user: Callable[..., TestClient]) -> None:
    dataset = device.dataset()
    for _ in range(5):
        device.new_item(dataset)
    other = Device(make_user("b@example.com"))
    first = other.push_raw()["seq"]
    other.dataset()
    assert other.push_raw()["seq"] == first + 1


def test_deleting_a_user_removes_their_data(
    app: FastAPI, admin: TestClient, make_user: Callable[..., TestClient]
) -> None:
    user = make_user("b@example.com")
    device = Device(user)
    device.new_item(device.dataset())
    user_id = user.get("/api/v1/me").json()["id"]
    assert admin.delete(f"/api/v1/admin/users/{user_id}").status_code == 204
    db: Database = app.state.db
    with db.reader() as session:
        assert session.query(Item).filter(Item.user_id == user_id).count() == 0


def test_two_devices_converge_with_one_conflict_copy(
    device: Device, second_device: Device, fake_clock: FakeClock
) -> None:
    """A scripted day of offline editing on a laptop and a phone."""
    laptop, phone = device, second_device
    dataset = laptop.dataset("Groceries")
    tags = laptop.prop(dataset, "multi", "Tags")
    home, work = laptop.option(tags, "Home"), laptop.option(tags, "Work", "a1")
    milk = laptop.new_item(dataset, "Milk")
    plan = laptop.new_item(dataset, "Plan", body=_doc("first"))
    laptop.pull()
    phone.pull()

    # Both go offline and edit.
    fake_clock.advance(MINUTE)
    laptop_ops = [
        laptop.op("item", plan, {"body": _doc("laptop version")}),
        laptop.op("item", milk, {f"value:{tags}": {"add": [home]}}),
    ]
    fake_clock.advance(MINUTE)
    phone_ops = [
        phone.op("item", plan, {"body": _doc("phone version"), "starred": True}),
        phone.op("item", milk, {f"value:{tags}": {"add": [work]}}),
    ]

    assert laptop.sync(*laptop_ops) == ["applied"] * 2
    assert phone.sync(*phone_ops) == ["applied"] * 2
    laptop.pull()

    assert laptop.rows == phone.rows
    assert laptop.item(plan)["body"] == _doc("phone version")
    assert laptop.item(plan)["starred"] is True
    assert laptop.item(milk)["values"][tags] == [home, work]
    copies = [i for i in laptop.live("items").values() if i["conflict_of"]]
    assert [(c["conflict_of"], c["body"]) for c in copies] == [(plan, _doc("laptop version"))]


def _doc(text: str) -> dict[str, Any]:
    return {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": text}]}]}


def _trash(device: Device, entity: str, row_id: str, at: int) -> None:
    assert device.sync(device.op(entity, row_id, {"trashed_at": at})) == ["applied"]


def test_trash_purge(app: FastAPI, device: Device, fake_clock: FakeClock) -> None:
    dataset = device.dataset()
    old, recent, kept = (device.new_item(dataset, "x") for _ in range(3))
    sub = device.new_item(dataset, "sub", parent_id=old)
    gone_dataset = device.dataset("Old list")
    gone_item = device.new_item(gone_dataset)
    page = device.create("page", {"name": "Old page", "position": "a1"})
    _trash(device, "item", old, fake_clock.now - 8 * DAY_MS)
    _trash(device, "item", recent, fake_clock.now - 6 * DAY_MS)
    _trash(device, "dataset", gone_dataset, fake_clock.now - 8 * DAY_MS)
    _trash(device, "page", page, fake_clock.now - 8 * DAY_MS)

    run_maintenance(app, clean_up=False)
    device.pull()
    assert device.item(old)["deleted"] is True
    assert device.item(sub)["deleted"] is True
    assert device.item(recent)["deleted"] is False
    assert device.item(kept)["deleted"] is False
    assert device.row("datasets", gone_dataset)["deleted"] is True
    assert device.item(gone_item)["deleted"] is True
    assert device.row("pages", page)["deleted"] is True

    # A device still holding an edit to the purged item learns it is gone.
    assert device.push(device.op("item", old, {"title": "late"})) == ["gone"]


def test_trash_retention_is_set_by_an_admin(
    app: FastAPI, admin: TestClient, device: Device, fake_clock: FakeClock
) -> None:
    item = device.new_item(device.dataset())
    _trash(device, "item", item, fake_clock.now - 4 * DAY_MS)
    run_maintenance(app, clean_up=False)
    device.pull()
    assert device.item(item)["deleted"] is False

    assert admin.patch("/api/v1/admin/settings", json={"trash_retention_days": 3}).status_code == 200
    run_maintenance(app, clean_up=False)
    device.pull()
    assert device.item(item)["deleted"] is True


def test_trash_purge_can_be_switched_off(
    app: FastAPI, admin: TestClient, device: Device, fake_clock: FakeClock
) -> None:
    assert admin.patch("/api/v1/admin/settings", json={"trash_retention_days": 0}).status_code == 200
    item = device.new_item(device.dataset())
    _trash(device, "item", item, 0)
    db: Database = app.state.db
    with db.writer() as session:
        assert maintenance.purge_expired_trash(session) == {}
    device.pull()
    assert device.item(item)["deleted"] is False


def test_nightly_cleanup(app: FastAPI, admin: TestClient, device: Device, fake_clock: FakeClock) -> None:
    invite_url(admin)
    device.dataset()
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


def test_event_stream_announces_changes(app: FastAPI, device: Device, second_device: Device) -> None:
    app.state.sse_heartbeat_s = 0.05
    start = second_device.push_raw()["seq"]
    with device.client.stream("GET", "/api/v1/sync/events") as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["x-accel-buffering"] == "no"
        lines = response.iter_lines()
        assert _read_event(lines) == str(start)
        second_device.dataset()
        assert _read_event(lines) == str(start + 1)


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
