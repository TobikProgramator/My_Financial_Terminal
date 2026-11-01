"""chart layouts: key guests by a cookie id instead of sharing one NULL-user layout

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-01 18:30:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Layouts saved by guests so far were shared by every visitor; nobody owns them, so drop them.
    op.execute("DELETE FROM chart_layouts WHERE user_id IS NULL")
    with op.batch_alter_table("chart_layouts") as batch:
        batch.add_column(sa.Column("guest_id", sa.String(length=36), nullable=True))
        batch.create_index("ix_chart_layouts_guest_id", ["guest_id"])
        batch.create_unique_constraint("uq_chart_layout_guest", ["guest_id", "instrument_id"])


def downgrade() -> None:
    with op.batch_alter_table("chart_layouts") as batch:
        batch.drop_constraint("uq_chart_layout_guest", type_="unique")
        batch.drop_index("ix_chart_layouts_guest_id")
        batch.drop_column("guest_id")
