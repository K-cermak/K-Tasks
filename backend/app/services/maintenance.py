from sqlalchemy import delete, or_
from sqlalchemy.orm import Session

from app.models import AppliedOp, AuthSession, Invite
from app.services import clock
from app.services.clock import DAY_MS

APPLIED_OPS_RETENTION_MS = 30 * DAY_MS


def clean_up(db: Session) -> None:
    """Nightly: expired sessions, used or expired links, and old idempotency records."""
    now = clock.now_ms()
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    db.execute(delete(Invite).where(or_(Invite.used_at.is_not(None), Invite.expires_at <= now)))
    db.execute(delete(AppliedOp).where(AppliedOp.created_at < now - APPLIED_OPS_RETENTION_MS))
    db.commit()
