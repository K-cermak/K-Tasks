"""block header

Revision ID: 8c1f4a7d2e90
Revises: 62db733974aa
Create Date: 2027-01-02 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "8c1f4a7d2e90"
down_revision: str | None = "62db733974aa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The default fills the blocks that already exist, which keep their header.
    op.add_column("blocks", sa.Column("show_header", sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    op.drop_column("blocks", "show_header")
