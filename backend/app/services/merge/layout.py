"""Pages, rows, columns and blocks, with the layout rules of SPEC 5.6."""

from typing import Any

from sqlalchemy import func, select

from app.models import Blob, Block, Column, Dataset, Page, Row
from app.schemas.richtext import MAX_CONTENT_CHARS
from app.schemas.sync import BlockFields, ColumnFields, Op, PageFields, RowFields
from app.services.merge.core import (
    Conflicts,
    OpGoneError,
    OpRejectedError,
    check_uuid,
    json_size,
    require,
    validate,
)
from app.services.merge.items import Items

MAX_PAGES = 200
MAX_BLOCKS_PER_PAGE = 300
# The interface never makes more than four (SPEC 5.6); the server only refuses the absurd.
MAX_COLUMNS_PER_ROW = 12


class Layout(Items):
    # Pages

    def _page(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Page, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.purge_page(self.live(Page, op.id), at)
            return
        _, values = validate(PageFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "position")
            if len(self.rows(Page)) >= MAX_PAGES:
                raise OpRejectedError("too_large")
            data = {**PageFields().model_dump(), **values}
            data["created_at"] = min(data["created_at"] or at, self.now)
            row = Page(user_id=self.user.id, id=op.id, deleted=False, **data)
            self.stamp_new(row, set(data) - {"created_at"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        self.merge(row, values, op, set(), conflicts)

    # Rows

    def _row(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Row, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            target = self.live(Row, op.id)
            if self.rows(Column, Column.row_id == target.id):
                raise OpRejectedError("not_empty")
            self.tombstone(target)
            return
        _, values = validate(RowFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "page_id", "position")
            self.live(Page, values["page_id"])
            row = Row(user_id=self.user.id, id=op.id, deleted=False, **values)
            self.stamp_new(row, {"position"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        if values.get("page_id", row.page_id) != row.page_id:
            raise OpRejectedError("immutable_field")
        self.merge(row, values, op, set(), conflicts)

    # Columns

    def _column(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Column, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            target = self.live(Column, op.id)
            if self.rows(Block, Block.column_id == target.id):
                raise OpRejectedError("not_empty")
            self.tombstone(target)
            return
        _, values = validate(ColumnFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "row_id", "width", "position")
            parent = self.get(Row, values["row_id"])
            if parent is None or parent.deleted:
                raise OpRejectedError("parent_gone")
            if len(self.rows(Column, Column.row_id == parent.id)) >= MAX_COLUMNS_PER_ROW:
                raise OpRejectedError("too_large")
            row = Column(user_id=self.user.id, id=op.id, deleted=False, **values)
            self.stamp_new(row, {"width", "position"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        if values.get("row_id", row.row_id) != row.row_id:
            raise OpRejectedError("immutable_field")
        self.merge(row, values, op, set(), conflicts)

    # Blocks

    def _column_on(self, page_id: str, column_id: str) -> Column:
        """A live column in a live row of the page; a tombstoned parent is `parent_gone` (SPEC 5.6)."""
        column = self.get(Column, column_id)
        if column is None or column.deleted:
            raise OpRejectedError("parent_gone")
        row = self.get(Row, column.row_id)
        if row is None or row.deleted:
            raise OpRejectedError("parent_gone")
        if row.page_id != page_id:
            raise OpRejectedError("invalid_parent")
        return column

    def _block(self, op: Op, conflicts: Conflicts) -> None:
        row = self.get(Block, op.id)
        at = min(op.edited_at, self.now)
        if op.kind == "purge":
            self.tombstone(self.live(Block, op.id))
            return
        _, values = validate(BlockFields, op.fields)
        if row is None:
            check_uuid(op.id)
            require(values, "page_id", "column_id", "position", "kind")
            page = self.live(Page, values["page_id"])
            self._column_on(page.id, values["column_id"])
            count = self.db.scalar(
                select(func.count())
                .select_from(Block)
                .where(Block.user_id == self.user.id, Block.page_id == page.id, Block.deleted.is_(False))
            )
            if (count or 0) >= MAX_BLOCKS_PER_PAGE:
                raise OpRejectedError("too_large")
            self._check_body(values)
            data = {**BlockFields().model_dump(), **values}
            self._check_kind(data)
            row = Block(user_id=self.user.id, id=op.id, deleted=False, **data)
            self.stamp_new(row, set(data) - {"page_id", "kind", "dataset_id"}, at, self.device)
            self.db.add(row)
            return
        if row.deleted:
            raise OpGoneError
        for name in ("page_id", "kind", "dataset_id"):
            if name in values and values[name] != getattr(row, name):
                raise OpRejectedError("immutable_field")
        if values.get("column_id", row.column_id) != row.column_id:
            self._column_on(row.page_id, values["column_id"])
        self._check_body(values)
        self.merge(row, values, op, set(), conflicts)

    @staticmethod
    def _check_body(values: dict[str, Any]) -> None:
        if "body" in values and json_size(values["body"]) > MAX_CONTENT_CHARS:
            raise OpRejectedError("too_large")

    def _check_kind(self, data: dict[str, object]) -> None:
        kind = data["kind"]
        if kind == "dataset" and "dataset_id" in data:
            dataset = self.get(Dataset, str(data["dataset_id"])) if data["dataset_id"] else None
            if dataset is None or dataset.kind != "dataset":
                raise OpRejectedError("invalid_parent")
            if dataset.deleted:
                raise OpGoneError
        image = data.get("blob_hash") if kind == "image" else ""
        if image is None or (image and self.get(Blob, str(image)) is None):
            raise OpRejectedError("blob_missing")

    # Purges that reach across pages (SPEC 5.5)

    def remove_blocks(self, blocks: list[Block]) -> None:
        """Tombstones blocks, then the columns and rows that leaves empty."""
        columns = {b.column_id for b in blocks}
        for block in blocks:
            self.tombstone(block)
        rows: set[str] = set()
        for column_id in sorted(columns):
            column = self.get(Column, column_id)
            if column is None or column.deleted or self.rows(Block, Block.column_id == column_id):
                continue
            rows.add(column.row_id)
            self.tombstone(column)
        for row_id in sorted(rows):
            row = self.get(Row, row_id)
            if row is not None and not row.deleted and not self.rows(Column, Column.row_id == row_id):
                self.tombstone(row)

    def purge_page(self, page: Page, at: int) -> None:
        del at
        for block in self.rows(Block, Block.page_id == page.id):
            self.tombstone(block)
        for row in self.rows(Row, Row.page_id == page.id):
            for column in self.rows(Column, Column.row_id == row.id):
                self.tombstone(column)
            self.tombstone(row)
        self.remove_blocks(self.blocks_showing("link", "page", page.id))
        self.tombstone(page)
        if self.user.home_page_id == page.id:
            self.user.home_page_id = None
