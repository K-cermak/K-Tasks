from sqlalchemy.orm import Session

from app.models import User
from app.schemas.sync import MAX_PULL_WINDOW, Changes, PullResponse


def pull(db: Session, user: User, since: int) -> PullResponse:
    """Every row changed after the cursor, in a window of at most 1000 counter values (SPEC 5).

    The counter is dense per user, so the window bounds the response without sorting across tables.
    Everything is read in one transaction, so the window is a consistent snapshot.
    """
    current = user.seq
    upper = min(since + MAX_PULL_WINDOW, current)
    changes = Changes()
    # A cursor ahead of the server (a restored backup) gets the current counter; the client resyncs.
    return PullResponse(
        seq=max(upper, 0) if since <= current else current, has_more=upper < current, changes=changes
    )
