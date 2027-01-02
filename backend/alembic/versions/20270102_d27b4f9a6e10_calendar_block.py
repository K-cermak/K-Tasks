"""calendar block

Revision ID: d27b4f9a6e10
Revises: a5c81e0f7d34
Create Date: 2027-01-02 21:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d27b4f9a6e10"
down_revision: str | None = "a5c81e0f7d34"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("blocks", sa.Column("calendars", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("blocks", sa.Column("days", sa.Integer(), nullable=False, server_default="7"))
    op.add_column(
        "blocks", sa.Column("show_location", sa.Boolean(), nullable=False, server_default=sa.true())
    )


def downgrade() -> None:
    op.drop_column("blocks", "show_location")
    op.drop_column("blocks", "days")
    op.drop_column("blocks", "calendars")
