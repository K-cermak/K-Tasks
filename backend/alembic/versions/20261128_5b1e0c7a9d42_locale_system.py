"""locale follows the device

Revision ID: 5b1e0c7a9d42
Revises: c363220fd475
Create Date: 2026-11-28 10:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "5b1e0c7a9d42"
down_revision: str | None = "c363220fd475"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # English was the only language before, so "en" was never a choice, only the default.
    op.execute("UPDATE users SET locale = 'system' WHERE locale = 'en'")


def downgrade() -> None:
    op.execute("UPDATE users SET locale = 'en' WHERE locale = 'system'")
