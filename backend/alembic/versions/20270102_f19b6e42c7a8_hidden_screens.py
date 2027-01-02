"""hidden screens

Revision ID: f19b6e42c7a8
Revises: d47a0c83e5f2
Create Date: 2027-01-02 15:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f19b6e42c7a8"
down_revision: str | None = "d47a0c83e5f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("hidden_screens", sa.JSON(), nullable=False, server_default=sa.text("'[]'"))
    )


def downgrade() -> None:
    op.drop_column("users", "hidden_screens")
