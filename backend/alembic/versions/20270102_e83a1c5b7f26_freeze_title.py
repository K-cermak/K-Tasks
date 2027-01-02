"""freeze the title column of tables

Revision ID: e83a1c5b7f26
Revises: d27b4f9a6e10
Create Date: 2027-01-02 23:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e83a1c5b7f26"
down_revision: str | None = "d27b4f9a6e10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for table in ("datasets", "blocks"):
        op.add_column(
            table, sa.Column("freeze_title", sa.Boolean(), nullable=False, server_default=sa.true())
        )


def downgrade() -> None:
    for table in ("blocks", "datasets"):
        op.drop_column(table, "freeze_title")
