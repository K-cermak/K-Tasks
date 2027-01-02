"""text block background and editing

Revision ID: a5c81e0f7d34
Revises: f19b6e42c7a8
Create Date: 2027-01-02 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a5c81e0f7d34"
down_revision: str | None = "f19b6e42c7a8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("blocks", sa.Column("background", sa.String(length=16), nullable=False, server_default=""))
    op.add_column("blocks", sa.Column("always_edit", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("blocks", "always_edit")
    op.drop_column("blocks", "background")
