"""start screen

Revision ID: d47a0c83e5f2
Revises: b3e6d95a1c47
Create Date: 2027-01-02 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d47a0c83e5f2"
down_revision: str | None = "b3e6d95a1c47"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("start_screen", sa.String(length=8), nullable=False, server_default="last")
    )


def downgrade() -> None:
    op.drop_column("users", "start_screen")
