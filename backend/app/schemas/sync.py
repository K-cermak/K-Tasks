from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.services.positions import InvalidKeyError, validate_key

MAX_OPS_PER_PUSH = 200
MAX_PULL_WINDOW = 1000

Uuid = Annotated[
    str, StringConstraints(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
]
Timestamp = Annotated[int, Field(ge=0)]


def _check_position(value: str) -> str:
    try:
        validate_key(value)
    except InvalidKeyError as exc:
        raise ValueError("invalid position") from exc
    return value


Position = Annotated[str, StringConstraints(max_length=128), AfterValidator(_check_position)]


class Op(BaseModel):
    op_id: Uuid
    entity: str = Field(max_length=32)
    id: str = Field(max_length=80)
    kind: Literal["upsert", "purge"]
    fields: dict[str, Any] = {}
    base_seq: int = Field(ge=0)
    edited_at: Timestamp


class PushRequest(BaseModel):
    device_id: str = Field(min_length=1, max_length=64)
    ops: list[Op] = Field(max_length=MAX_OPS_PER_PUSH)


class OpResult(BaseModel):
    op_id: str
    status: Literal["applied", "gone", "rejected"]
    error: str | None = None


class PushResponse(BaseModel):
    seq: int
    results: list[OpResult]


class Changes(BaseModel):
    """The rows changed in a pull window, one list per entity (SPEC 5.1)."""


class PullResponse(BaseModel):
    seq: int
    has_more: bool
    changes: Changes
