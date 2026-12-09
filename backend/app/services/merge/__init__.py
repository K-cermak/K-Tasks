"""The single write path for synced data (SPEC 5): pushes, and the changes the server makes itself.

Every change to a synced row goes through a Batch, which bumps the user's change counter, stamps
field metadata, settles concurrent edits field by field, applies derived changes and creates
conflict copies.
"""

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AppliedOp, User
from app.schemas.sync import Op, OpResult, PushRequest, PushResponse
from app.services.merge.batch import Batch
from app.services.merge.core import SERVER_DEVICE

__all__ = ["SERVER_DEVICE", "Batch", "push", "server_op"]


def push(db: Session, user: User, request: PushRequest) -> PushResponse:
    batch = Batch(db, user, request.device_id)
    results: list[OpResult] = []
    for op in request.ops:
        stored = db.get(AppliedOp, (user.id, op.op_id))
        if stored is not None:
            results.append(OpResult.model_validate(stored.result))
            continue
        result = batch.apply(op)
        # blob_missing is the one rejection the client retries with the same op after uploading.
        if result.error != "blob_missing":
            db.add(
                AppliedOp(user_id=user.id, op_id=op.op_id, result=result.model_dump(), created_at=batch.now)
            )
            db.flush()
        results.append(result)
    batch.finish()
    db.commit()
    return PushResponse(seq=user.seq, results=results)


def server_op(
    batch: Batch, entity: str, row_id: str, fields: dict[str, Any] | None = None, *, purge: bool = False
) -> OpResult:
    """A change the server makes itself, applied exactly like a client op (SPEC 5.7, 7.8)."""
    op = Op(
        op_id=str(uuid.uuid4()),
        entity=entity,
        id=row_id,
        kind="purge" if purge else "upsert",
        fields=fields or {},
        base_seq=0,
        edited_at=batch.now,
    )
    return batch.apply(op)
