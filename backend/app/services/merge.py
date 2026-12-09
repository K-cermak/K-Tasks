"""The single write path for synced data: applies client ops with the merge rules of SPEC 5.

No entity is synced yet, so every op is rejected as unknown; the replay of a pushed op is still
answered from applied_ops, as the protocol requires.
"""

from sqlalchemy.orm import Session

from app.models import AppliedOp, User
from app.schemas.sync import Op, OpResult, PushRequest, PushResponse
from app.services import clock


def _apply(op: Op) -> OpResult:
    return OpResult(op_id=op.op_id, status="rejected", error="unknown_entity")


def push(db: Session, user: User, request: PushRequest) -> PushResponse:
    now = clock.now_ms()
    results: list[OpResult] = []
    for op in request.ops:
        stored = db.get(AppliedOp, (user.id, op.op_id))
        if stored is not None:
            results.append(OpResult.model_validate(stored.result))
            continue
        result = _apply(op)
        db.add(AppliedOp(user_id=user.id, op_id=op.op_id, result=result.model_dump(), created_at=now))
        db.flush()
        results.append(result)
    db.commit()
    return PushResponse(seq=user.seq, results=results)
