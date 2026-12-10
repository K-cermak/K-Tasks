"""A Batch applies one push, or one change the server makes, for one user (SPEC 5)."""

from collections.abc import Callable

from sqlalchemy.orm import Session

from app.models import Attachment, Block, Dataset, Item, Option, Property, User
from app.schemas.sync import Op, OpResult
from app.services import reminders
from app.services.merge.core import Conflicts, OpGoneError, OpRejectedError
from app.services.merge.layout import Layout


class Batch(Layout):
    """Applies ops in the caller's transaction; finish() writes the conflict copies and brings the
    reminder schedule up to date."""

    def __init__(self, db: Session, user: User, device_id: str) -> None:
        super().__init__(db, user, device_id)
        self.snapshots = {}
        self.conflicts = Conflicts()
        self.start_seq = user.seq

    def apply(self, op: Op) -> OpResult:
        conflicts = Conflicts()
        try:
            with self.db.begin_nested():
                self._handler(op.entity)(op, conflicts)
        except OpRejectedError as exc:
            return OpResult(op_id=op.op_id, status="rejected", error=exc.code)
        except OpGoneError:
            return OpResult(op_id=op.op_id, status="gone")
        self.conflicts.absorb(conflicts)
        return OpResult(op_id=op.op_id, status="applied")

    def _handler(self, entity: str) -> Callable[[Op, Conflicts], None]:
        handlers = {
            "dataset": self._dataset,
            "property": self._property,
            "option": self._option,
            "item": self._item,
            "attachment": self._attachment,
            "page": self._page,
            "row": self._row,
            "column": self._column,
            "block": self._block,
        }
        handler = handlers.get(entity)
        if handler is None:
            raise OpRejectedError("unknown_entity")
        return handler

    def finish(self) -> None:
        self.copy_conflicts()
        # The reminder schedule follows every change of this batch (SPEC 10).
        reminders.refresh_changed(self.db, self.user, self.start_seq)

    def purge_dataset(self, dataset: Dataset, at: int) -> None:
        del at
        for item in self.rows(Item, Item.dataset_id == dataset.id):
            for attachment in self.rows(Attachment, Attachment.item_id == item.id):
                self.tombstone(attachment)
            self.tombstone(item)
        for prop in self.rows(Property, Property.dataset_id == dataset.id):
            for option in self.rows(Option, Option.property_id == prop.id):
                self.tombstone(option)
            self.tombstone(prop)
        blocks: list[Block] = [
            *self.blocks_showing("dataset", "dataset", dataset.id),
            *self.blocks_showing("link", "dataset", dataset.id),
        ]
        self.remove_blocks(blocks)
        self.tombstone(dataset)
