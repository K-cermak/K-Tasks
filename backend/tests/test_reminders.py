from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import scheduler
from app.config import Settings
from app.db import Database
from app.models import NotificationLog, ReminderSchedule
from app.services.notify import devices
from app.services.reminders import Delivery, DeliveryError, Sender, slots
from tests.conftest import FakeClock
from tests.sync_helpers import Device, new_id

MAIL_SERVER = {"host": "mail.example.com", "from_address": "tasks@example.com"}


def ms(moment: str) -> int:
    return int(datetime.fromisoformat(moment).replace(tzinfo=UTC).timestamp() * 1000)


class Outbox:
    """Stands in for push and SMTP: records what would have been sent, or fails on request."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []
        self.failing: set[str] = set()

    def sender(self, channel: str) -> Sender:
        def send(_db: Any, _settings: Settings, delivery: Delivery) -> None:
            if channel in self.failing:
                raise DeliveryError(f"{channel} is down")
            self.sent.append((channel, delivery.item.title, delivery.path))

        return send

    def senders(self) -> dict[str, Sender]:
        return {"push": self.sender("push"), "email": self.sender("email")}


@pytest.fixture(autouse=True)
def public_push_endpoints(monkeypatch: pytest.MonkeyPatch) -> None:
    """The made-up push hosts here do not resolve; the address check has tests of its own."""
    monkeypatch.setattr(devices, "endpoint_allowed", lambda _endpoint: True)  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]


@pytest.fixture
def outbox() -> Outbox:
    return Outbox()


@pytest.fixture
def run(app: FastAPI, settings: Settings, outbox: Outbox) -> Callable[[], None]:
    def tick() -> None:
        scheduler.send_reminders(app.state.db, settings, outbox.senders())

    return tick


class Tasks:
    """A Tasks dataset with Done and Due, on one device of a user who gets push and e-mail."""

    def __init__(self, device: Device) -> None:
        self.device = device
        self.dataset, self.done, self.due = new_id(), new_id(), new_id()
        assert (
            device.push(
                device.op("dataset", self.dataset, {"name": "Tasks", "position": "a0"}),
                device.op(
                    "property", self.done, {"dataset_id": self.dataset, "type": "checkbox", "position": "a0"}
                ),
                device.op(
                    "property", self.due, {"dataset_id": self.dataset, "type": "date", "position": "a1"}
                ),
            )
            == ["applied"] * 3
        )
        self.set_dataset(done_property_id=self.done, due_property_id=self.due)

    def set_dataset(self, **fields: Any) -> None:
        assert self.device.push(self.device.op("dataset", self.dataset, fields, base_seq=0)) == ["applied"]

    def item(self, title: str, due: str, *reminders: dict[str, Any]) -> str:
        item_id = new_id()
        fields = {
            "dataset_id": self.dataset,
            "title": title,
            "position": "a0",
            "reminders": list(reminders),
            f"value:{self.due}": {"start": due},
        }
        assert self.device.push(self.device.op("item", item_id, fields)) == ["applied"]
        return item_id

    def update(self, item_id: str, **fields: Any) -> None:
        assert self.device.push(self.device.op("item", item_id, fields, base_seq=0)) == ["applied"]


@pytest.fixture
def tasks(admin: TestClient, device: Device, fake_clock: FakeClock) -> Tasks:
    fake_clock.now = ms("2026-11-20T12:00:00")
    assert admin.put("/api/v1/admin/smtp", json=MAIL_SERVER).status_code == 200
    assert admin.patch("/api/v1/me", json={"email_reminders_enabled": True}).status_code == 200
    keys = {"p256dh": "key", "auth": "secret"}
    subscribed = admin.post(
        "/api/v1/me/push-subscriptions", json={"endpoint": "https://push.example.com/1", "keys": keys}
    )
    assert subscribed.status_code == 204
    return Tasks(device)


def test_a_reminder_goes_out_once_on_each_channel_and_opens_the_item(
    tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    item = tasks.item("Call the office", "2026-11-20T12:10", {"before": 5})
    fake_clock.now = ms("2026-11-20T12:04:59")
    run()
    assert outbox.sent == []
    fake_clock.now = ms("2026-11-20T12:05:10")
    run()
    run()
    path = f"/dataset/{tasks.dataset}?item={item}"
    assert sorted(outbox.sent) == [("email", "Call the office", path), ("push", "Call the office", path)]

    # An edit after it fired, or a restart that recomputes the schedule, sends nothing again.
    tasks.update(item, title="Call the passport office")
    run()
    assert len(outbox.sent) == 2


def test_done_trashed_and_archived_items_do_not_remind(
    tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    done = tasks.item("Done", "2026-11-20T13:00", {"before": 0})
    tasks.update(done, **{f"value:{tasks.done}": True})
    trashed = tasks.item("Trashed", "2026-11-20T13:00", {"before": 0})
    tasks.update(trashed, trashed_at=fake_clock.now)
    fake_clock.now = ms("2026-11-20T13:00:00")
    run()
    assert outbox.sent == []

    # Unchecked again, it reminds; an archived dataset silences all of its items.
    fake_clock.now = ms("2026-11-20T13:30:00")
    tasks.update(done, **{f"value:{tasks.done}": False, f"value:{tasks.due}": {"start": "2026-11-20T14:00"}})
    tasks.item("Later", "2026-11-20T14:00", {"before": 0})
    tasks.set_dataset(archived=True)
    fake_clock.now = ms("2026-11-20T14:00:00")
    run()
    assert outbox.sent == []
    tasks.set_dataset(archived=False)
    run()
    assert sorted(title for _, title, _ in outbox.sent) == ["Done", "Done", "Later", "Later"]


def test_a_reminder_more_than_fifteen_minutes_late_is_skipped(
    tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    tasks.item("Missed", "2026-11-20T12:30", {"before": 0})
    tasks.item("Just late", "2026-11-20T12:40", {"before": 0})
    # The server was down from 12:29 to 12:50.
    fake_clock.now = ms("2026-11-20T12:50:00")
    run()
    assert sorted(title for _, title, _ in outbox.sent) == ["Just late", "Just late"]


def test_a_failing_channel_is_tried_three_times_without_resending_the_other(
    app: FastAPI, tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    tasks.item("Dentist", "2026-11-20T12:30", {"before": 0})
    outbox.failing.add("email")
    fake_clock.now = ms("2026-11-20T12:30:00")
    for _ in range(5):
        run()
        fake_clock.now += 30_000
    assert outbox.sent == [("push", "Dentist", outbox.sent[0][2])]
    db: Database = app.state.db
    with db.reader() as session:
        log = {e.channel: (e.status, e.attempts) for e in session.scalars(select(NotificationLog))}
        assert log == {"push": ("sent", 1), "email": ("failed", 3)}
        assert session.scalars(select(ReminderSchedule.fire_at)).all() == [None]


def test_date_only_reminders_follow_the_time_zone_and_its_changes(
    admin: TestClient, tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    assert admin.patch("/api/v1/me", json={"timezone": "Europe/Prague"}).status_code == 200
    # The day before at 9:00 in Prague, UTC+1 in November; a "before" reminder does not apply.
    tasks.item("Bins", "2026-11-25", {"days": 1, "at": "09:00"}, {"before": 30})
    fake_clock.now = ms("2026-11-24T07:59:00")
    run()
    assert outbox.sent == []
    # In New York the same wall-clock time is six hours later.
    assert admin.patch("/api/v1/me", json={"timezone": "America/New_York"}).status_code == 200
    fake_clock.now = ms("2026-11-24T08:01:00")
    run()
    assert outbox.sent == []
    fake_clock.now = ms("2026-11-24T14:00:00")
    run()
    assert len(outbox.sent) == 2


def test_moving_the_due_date_lets_a_sent_reminder_fire_again(
    tasks: Tasks, fake_clock: FakeClock, outbox: Outbox, run: Callable[[], None]
) -> None:
    item = tasks.item("Water plants", "2026-11-20T12:30", {"before": 0})
    fake_clock.now = ms("2026-11-20T12:30:00")
    run()
    tasks.update(item, **{f"value:{tasks.due}": {"start": "2026-11-21T12:30"}})
    fake_clock.now = ms("2026-11-21T12:30:00")
    run()
    assert len(outbox.sent) == 4


def test_daylight_saving_in_prague_and_new_york() -> None:
    # Summer time in Prague starts on 29 March 2026: 09:00 that day is UTC+2.
    assert slots([{"before": 0}], "2026-03-29T09:00", "Europe/Prague") == {"b:0": ms("2026-03-29T07:00")}
    # 02:30 does not exist that night; it counts as the hour before the change.
    assert slots([{"before": 0}], "2026-03-29T02:30", "Europe/Prague") == {"b:0": ms("2026-03-29T01:30")}
    # The day before at 9:00, across the change: still winter time on the 28th.
    assert slots([{"days": 1, "at": "09:00"}], "2026-03-29", "Europe/Prague") == {
        "d:1@09:00": ms("2026-03-28T08:00")
    }
    # New York repeats 01:30 on 1 November 2026; the first, summer-time one counts.
    assert slots([{"before": 0}], "2026-11-01T01:30", "America/New_York") == {"b:0": ms("2026-11-01T05:30")}
    # Minutes before count real time: 70 minutes before 03:05 on the day summer time starts in New
    # York is 00:55 standard time, not 01:55.
    assert slots([{"before": 70}], "2026-03-08T03:05", "America/New_York") == {"b:70": ms("2026-03-08T05:55")}


def test_push_subscriptions_belong_to_one_user(
    admin: TestClient, make_user: Callable[..., TestClient]
) -> None:
    endpoint = {"endpoint": "https://push.example.com/shared"}
    keys = {"p256dh": "key", "auth": "secret"}
    assert admin.post("/api/v1/me/push-subscriptions", json={**endpoint, "keys": keys}).status_code == 204
    other = make_user("b@example.com")
    assert other.post("/api/v1/me/push-subscriptions/check", json=endpoint).json() is False
    # Another user cannot remove it.
    assert other.post("/api/v1/me/push-subscriptions/remove", json=endpoint).status_code == 204
    assert admin.post("/api/v1/me/push-subscriptions/check", json=endpoint).json() is True
