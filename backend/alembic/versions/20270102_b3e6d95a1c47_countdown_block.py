"""countdown block

Revision ID: b3e6d95a1c47
Revises: 8c1f4a7d2e90
Create Date: 2027-01-02 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b3e6d95a1c47"
down_revision: str | None = "8c1f4a7d2e90"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # "countdown" is longer than the 8 characters `kind` was declared with. SQLite does not enforce
    # the length, so the table is not rebuilt for it.
    op.add_column("blocks", sa.Column("date", sa.String(length=16), nullable=False, server_default=""))
    op.add_column(
        "blocks", sa.Column("precision", sa.String(length=8), nullable=False, server_default="days")
    )
    op.add_column("blocks", sa.Column("yearly", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("blocks", sa.Column("show_date", sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    for column in ("show_date", "yearly", "precision", "date"):
        op.drop_column("blocks", column)
