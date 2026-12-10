"""Item reminders: when each fires next, and delivering them (SPEC 10).

Each reminder of an item has a schedule row with `fire_at`, so a tick of the background loop is one
indexed query for what is due. The merge service recomputes the rows of every item a batch changed,
and of every item of a dataset whose roles, archive or trash state changed; a change of time zone
recomputes all of a user's.
"""

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, cast
from zoneinfo import ZoneInfo

from sqlalchemy import CursorResult, delete, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import (
    Dataset,
    Item,
    NotificationLog,
    Option,
    Property,
    PushSubscription,
    ReminderSchedule,
    User,
)
from app.services import clock, smtp

logger = logging.getLogger(__name__)

LATE_MS = 15 * 60 * 1000
MAX_ATTEMPTS = 3


def _instant(local: datetime, zone: str) -> int:
    """A wall-clock time in the user's zone as epoch milliseconds. A time skipped by a change to
    summer time counts as the hour before it, the first of a repeated hour as the earlier one."""
    return int(local.replace(tzinfo=ZoneInfo(zone)).timestamp() * 1000)


def slots(reminders: Iterable[Any], due: str, zone: str) -> dict[str, int]:
    """The fire time of each reminder that applies to the form of the due value (SPEC 4.8):
    minutes before the moment a due time is, or a wall-clock time of day some days before a due
    date, so "the day before at 9:00" stays at 9:00 across a change to summer time."""
    timed = "T" in due
    result: dict[str, int] = {}
    for reminder in reminders:
        if not isinstance(reminder, dict):
            continue
        if timed and "before" in reminder:
            minutes = int(reminder["before"])  # pyright: ignore[reportUnknownArgumentType]
            result[f"b:{minutes}"] = _instant(datetime.fromisoformat(due), zone) - minutes * 60_000
        elif not timed and "days" in reminder and "at" in reminder:
            days, at = int(reminder["days"]), str(reminder["at"])  # pyright: ignore[reportUnknownArgumentType]
            day = date.fromisoformat(due) - timedelta(days=days)
            local = datetime.combine(day, datetime.strptime(at, "%H:%M").time())
            result[f"d:{days}@{at}"] = _instant(local, zone)
    return result


class _Datasets:
    """What decides whether a dataset's items remind, looked up once per dataset."""

    def __init__(self, db: Session, user: User) -> None:
        self.db = db
        self.user = user
        self.cache: dict[str, tuple[Dataset | None, Property | None, Property | None]] = {}

    def _live(self, model: type[Dataset] | type[Property], row_id: str | None) -> Any:
        row = self.db.get(model, (self.user.id, row_id)) if row_id else None
        return row if row is not None and not row.deleted else None

    def get(self, dataset_id: str) -> tuple[Dataset | None, Property | None, Property | None]:
        if dataset_id not in self.cache:
            dataset: Dataset | None = self._live(Dataset, dataset_id)
            if dataset is None or dataset.archived or dataset.trashed_at is not None:
                self.cache[dataset_id] = (None, None, None)
            else:
                due: Property | None = self._live(Property, dataset.due_property_id)
                done: Property | None = self._live(Property, dataset.done_property_id)
                self.cache[dataset_id] = (dataset, due if due and due.type == "date" else None, done)
        return self.cache[dataset_id]

    def is_done(self, item: Item, done: Property | None) -> bool:
        if done is None:
            return False
        value = item.values.get(done.id)
        if done.type == "checkbox":
            return value is True
        option = self.db.get(Option, (self.user.id, value)) if isinstance(value, str) else None
        return option is not None and not option.deleted and option.group == "done"


def _due(item: Item, datasets: _Datasets) -> str | None:
    """The due value an item reminds about, or None when it does not remind at all."""
    if item.deleted or item.trashed_at is not None or not item.reminders:
        return None
    _, due, done = datasets.get(item.dataset_id)
    if due is None or datasets.is_done(item, done):
        return None
    value = cast(dict[str, Any] | None, item.values.get(due.id))
    start = value.get("start") if isinstance(value, dict) else None
    return start if isinstance(start, str) and start else None


def refresh(db: Session, user: User, item_ids: Iterable[str]) -> None:
    """Recomputes the schedule of these items after any change to them or their dataset.

    A reminder that came due up to 15 minutes ago is kept due, so an edit made just after it does
    not lose it; the delivery log keeps one that was sent from being sent again.
    """
    ids = list(set(item_ids))
    if not ids:
        return
    now = clock.now_ms()
    datasets = _Datasets(db, user)
    existing: dict[str, dict[str, ReminderSchedule]] = {}
    for chunk in (ids[i : i + 500] for i in range(0, len(ids), 500)):
        for row in db.scalars(
            select(ReminderSchedule).where(
                ReminderSchedule.user_id == user.id, ReminderSchedule.item_id.in_(chunk)
            )
        ):
            existing.setdefault(row.item_id, {})[row.slot] = row
        items = db.scalars(select(Item).where(Item.user_id == user.id, Item.id.in_(chunk)))
        found = {item.id: item for item in items}
        for item_id in chunk:
            item = found.get(item_id)
            due = _due(item, datasets) if item is not None else None
            wanted = slots(item.reminders, due, user.timezone) if item is not None and due else {}
            rows = existing.get(item_id, {})
            for slot, row in rows.items():
                if slot not in wanted:
                    db.delete(row)
            for slot, fire_at in wanted.items():
                row = rows.get(slot)
                if row is None:
                    row = ReminderSchedule(user_id=user.id, item_id=item_id, slot=slot)
                    db.add(row)
                row.occurrence = f"{due}|{slot}"
                row.fire_at = fire_at if fire_at >= now - LATE_MS else None


def refresh_changed(db: Session, user: User, since_seq: int) -> None:
    """After a batch: the items it changed, and all items of datasets whose roles, archive or trash
    state may have changed, or whose done property's options moved between groups."""
    item_ids = set(db.scalars(select(Item.id).where(Item.user_id == user.id, Item.seq > since_seq)))
    dataset_ids = set(
        db.scalars(select(Dataset.id).where(Dataset.user_id == user.id, Dataset.seq > since_seq))
    )
    changed_options = db.scalars(
        select(Option.property_id).where(Option.user_id == user.id, Option.seq > since_seq)
    )
    for property_id in set(changed_options):
        prop = db.get(Property, (user.id, property_id))
        if prop is not None:
            dataset_ids.add(prop.dataset_id)
    if dataset_ids:
        item_ids.update(
            db.scalars(
                select(Item.id).where(
                    Item.user_id == user.id, Item.dataset_id.in_(dataset_ids), Item.deleted.is_(False)
                )
            )
        )
    refresh(db, user, item_ids)


def refresh_user(db: Session, user: User) -> None:
    """After a change of time zone every reminder moves, as due values are wall-clock times."""
    ids = db.scalars(select(ReminderSchedule.item_id).where(ReminderSchedule.user_id == user.id))
    refresh(db, user, ids)


# Delivery


@dataclass
class Delivery:
    """What one reminder says, ready for each channel."""

    user: User
    item: Item
    dataset: Dataset
    due: str

    @property
    def path(self) -> str:
        return f"/dataset/{self.item.dataset_id}?item={self.item.id}"


Sender = Callable[[Session, Settings, Delivery], None]


class DeliveryError(Exception):
    """A channel failed in a way that is worth trying again."""


def channels(db: Session, user: User) -> list[str]:
    result: list[str] = []
    device = db.scalar(select(PushSubscription.id).where(PushSubscription.user_id == user.id).limit(1))
    if device is not None:
        result.append("push")
    if user.email_reminders_enabled and smtp.enabled(db):
        result.append("email")
    return result


def _log(db: Session, row: ReminderSchedule, channel: str) -> NotificationLog:
    entry = db.scalar(
        select(NotificationLog).where(
            NotificationLog.user_id == row.user_id,
            NotificationLog.item_id == row.item_id,
            NotificationLog.occurrence == row.occurrence,
            NotificationLog.channel == channel,
        )
    )
    if entry is None:
        entry = NotificationLog(
            user_id=row.user_id,
            item_id=row.item_id,
            occurrence=row.occurrence,
            channel=channel,
            status="pending",
            attempts=0,
            created_at=clock.now_ms(),
        )
        db.add(entry)
        db.flush()
    return entry


def fire(db: Session, settings: Settings, key: tuple[str, str, str], senders: dict[str, Sender]) -> None:
    """Delivers one due reminder on each channel, once.

    A channel that fails is tried again on later ticks, three times in all; the reminder is done
    once every channel has succeeded or given up. One more than 15 minutes late, because the server
    was down or the due date was moved into the past, is skipped rather than sent late.
    """
    row = db.get(ReminderSchedule, key)
    now = clock.now_ms()
    if row is None or row.fire_at is None or row.fire_at > now:
        return
    user = db.get(User, row.user_id)
    item = db.get(Item, (row.user_id, row.item_id))
    pending = False
    if user is not None and user.is_active and item is not None and now - row.fire_at <= LATE_MS:
        dataset = db.get(Dataset, (user.id, item.dataset_id))
        due = row.occurrence.split("|", 1)[0]
        assert dataset is not None
        delivery = Delivery(user, item, dataset, due)
        for channel in channels(db, user):
            entry = _log(db, row, channel)
            if entry.status in ("sent", "failed"):
                continue
            entry.attempts += 1
            try:
                senders[channel](db, settings, delivery)
            except DeliveryError as exc:
                entry.error = str(exc)[:1000]
                entry.status = "failed" if entry.attempts >= MAX_ATTEMPTS else "retry"
                pending = pending or entry.status == "retry"
                logger.info("Reminder for item %s via %s failed: %s", item.id, channel, exc)
            else:
                entry.status = "sent"
                entry.error = None
                entry.sent_at = now
            # Each channel is committed as soon as it is done, so a crash does not resend it.
            db.commit()
    if not pending:
        row.fire_at = None
    db.commit()


def due(db: Session) -> list[tuple[str, str, str]]:
    rows = db.execute(
        select(ReminderSchedule.user_id, ReminderSchedule.item_id, ReminderSchedule.slot)
        .where(ReminderSchedule.fire_at.is_not(None), ReminderSchedule.fire_at <= clock.now_ms())
        .order_by(ReminderSchedule.fire_at)
    )
    return [(u, i, s) for u, i, s in rows]


def clean_up_log(db: Session, keep_ms: int) -> int:
    """Forgets deliveries older than keep_ms. The log only has to outlive the 15 minutes in which a
    reminder could still fire, and a due date moved back to the same value."""
    cutoff = clock.now_ms() - keep_ms
    result = db.execute(delete(NotificationLog).where(NotificationLog.created_at < cutoff))
    return result.rowcount if isinstance(result, CursorResult) else 0
