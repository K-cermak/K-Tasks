"""The count of a dataset in the drawer, and the defaults for new datasets and blocks

Revision ID: 5d90e7b3a1c8
Revises: c4f07d92ab18
Create Date: 2027-01-02

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "5d90e7b3a1c8"
down_revision: str | None = "c4f07d92ab18"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = (("datasets", "show_count"), ("users", "new_dataset_count"), ("users", "new_block_header"))


def upgrade() -> None:
    for table, column in COLUMNS:
        op.add_column(table, sa.Column(column, sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    for table, column in reversed(COLUMNS):
        op.drop_column(table, column)
