from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class ReminderSchedule(Base):
    """When one reminder of an item fires next (SPEC 10). Not synced: the merge service keeps it.

    `slot` names the reminder within the item's list, such as "b:10" (ten minutes before) or
    "d:1@09:00" (the day before at nine). `occurrence` is the slot together with the due value it
    counts from, so moving the due date makes a reminder that can fire again.
    """

    __tablename__ = "reminder_schedule"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    slot: Mapped[str] = mapped_column(String(16), primary_key=True)
    occurrence: Mapped[str] = mapped_column(String(64))
    fire_at: Mapped[int | None] = mapped_column(index=True)


class PushSubscription(Base):
    """One browser profile that receives push notifications for a user."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(String(2000), unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[int]
    last_success_at: Mapped[int | None]


class NotificationLog(Base):
    """One delivery of one reminder occurrence on one channel; the unique key makes it once only."""

    __tablename__ = "notification_log"
    __table_args__ = (UniqueConstraint("user_id", "item_id", "occurrence", "channel"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[str] = mapped_column(String(36))
    occurrence: Mapped[str] = mapped_column(String(64))
    channel: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(8))
    error: Mapped[str | None] = mapped_column(String(1000))
    attempts: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[int] = mapped_column(index=True)
    sent_at: Mapped[int | None]
