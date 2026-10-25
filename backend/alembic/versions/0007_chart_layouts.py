"""chart layouts: user drawings and annotations per instrument

Revision ID: 0007
Revises: 0006
Create Date: 2026-10-25 21:00:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "chart_layouts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("instrument_id", sa.String(length=24), nullable=False),
        sa.Column("drawings", sa.JSON(), nullable=True),
        sa.Column("settings", sa.JSON(), nullable=True),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["instrument_id"], ["instruments.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "instrument_id", name="uq_chart_layout"),
    )
    op.create_index("ix_chart_layouts_user_id", "chart_layouts", ["user_id"])
    op.create_index("ix_chart_layouts_instrument_id", "chart_layouts", ["instrument_id"])


def downgrade() -> None:
    op.drop_index("ix_chart_layouts_instrument_id", table_name="chart_layouts")
    op.drop_index("ix_chart_layouts_user_id", table_name="chart_layouts")
    op.drop_table("chart_layouts")
