import logging

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.models import AppliedOp, AuthSession, Dataset, Invite, Item, Page, User
from app.services import clock, limits, reminders
from app.services.clock import DAY_MS
from app.services.merge import SERVER_DEVICE, Batch, server_op

logger = logging.getLogger(__name__)

APPLIED_OPS_RETENTION_MS = 30 * DAY_MS
NOTIFICATION_LOG_RETENTION_MS = 30 * DAY_MS
# Datasets first: purging one takes its items along, which then need no op of their own.
TRASHABLE = (("dataset", Dataset), ("page", Page), ("item", Item))


def purge_expired_trash(db: Session) -> dict[str, int]:
    """Purge items, datasets and pages that sat in the trash past the trash period (SPEC 5.7).

    Returns the new change counter of every user whose data was purged, for the event stream.
    """
    retention_days = limits.trash_retention_days(db)
    if retention_days == 0:
        return {}
    cutoff = clock.now_ms() - retention_days * DAY_MS
    batches: dict[str, Batch] = {}
    purged = 0
    for entity, model in TRASHABLE:
        expired = db.execute(
            select(model.user_id, model.id).where(
                model.deleted.is_(False), model.trashed_at.is_not(None), model.trashed_at < cutoff
            )
        ).all()
        for user_id, row_id in expired:
            batch = batches.get(user_id)
            if batch is None:
                user = db.get(User, user_id)
                if user is None:
                    continue
                batch = batches[user_id] = Batch(db, user, SERVER_DEVICE)
            if server_op(batch, entity, row_id, purge=True).status == "applied":
                purged += 1
    for batch in batches.values():
        batch.finish()
    db.commit()
    if purged:
        logger.info("Purged %d items, datasets and pages from the trash", purged)
    return {user_id: batch.user.seq for user_id, batch in batches.items() if batch.changed}


def clean_up(db: Session) -> None:
    """Nightly: expired sessions, used or expired links, old idempotency records and reminder log."""
    now = clock.now_ms()
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    db.execute(delete(Invite).where(or_(Invite.used_at.is_not(None), Invite.expires_at <= now)))
    db.execute(delete(AppliedOp).where(AppliedOp.created_at < now - APPLIED_OPS_RETENTION_MS))
    reminders.clean_up_log(db, NOTIFICATION_LOG_RETENTION_MS)
    db.commit()
