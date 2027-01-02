"""tags in calendar blocks

Revision ID: c4f07d92ab18
Revises: e83a1c5b7f26
Create Date: 2027-01-02 23:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4f07d92ab18"
down_revision: str | None = "e83a1c5b7f26"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("blocks", sa.Column("show_tags", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("blocks", sa.Column("only_tags", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    op.drop_column("blocks", "only_tags")
    op.drop_column("blocks", "show_tags")
