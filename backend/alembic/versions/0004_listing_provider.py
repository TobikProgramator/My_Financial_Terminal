"""on-demand listing provider: response cache, connection/quota status, saved properties

Revision ID: 0004
Revises: 0003
Create Date: 2026-10-25 15:00:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "provider_cache",
        sa.Column("key", sa.String(length=64), nullable=False),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("endpoint", sa.String(length=32), nullable=False),
        sa.Column("params", sa.JSON(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )
    op.create_index("ix_provider_cache_provider", "provider_cache", ["provider"])
    op.create_index("ix_provider_cache_fetched_at", "provider_cache", ["fetched_at"])
    op.create_table(
        "provider_status",
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("state", sa.String(length=24), nullable=False, server_default="unknown"),
        sa.Column("last_success_at", sa.DateTime(), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("last_error_code", sa.String(length=32), nullable=True),
        sa.Column("last_error_at", sa.DateTime(), nullable=True),
        sa.Column("quota_limit", sa.Integer(), nullable=True),
        sa.Column("quota_remaining", sa.Integer(), nullable=True),
        sa.Column("quota_reset_at", sa.DateTime(), nullable=True),
        sa.Column("quota_observed_at", sa.DateTime(), nullable=True),
        sa.Column("plan_name", sa.String(length=64), nullable=True),
        sa.Column("plan_history_months", sa.Integer(), nullable=True),
        sa.Column("checked_at", sa.DateTime(), nullable=True),
        sa.Column("month", sa.String(length=7), nullable=True),
        sa.Column("requests_made", sa.Integer(), nullable=False, server_default="0"),
        sa.PrimaryKeyConstraint("provider"),
    )
    op.create_table(
        "saved_properties",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("offer_id", sa.String(length=128), nullable=False),
        sa.Column("offer_type", sa.String(length=16), nullable=True),
        sa.Column("title", sa.String(length=300), nullable=True),
        sa.Column("location", sa.String(length=200), nullable=True),
        sa.Column("price_total", sa.Float(), nullable=True),
        sa.Column("living_area", sa.Float(), nullable=True),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("saved_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "offer_id", name="uq_saved_property"),
    )
    op.create_index("ix_saved_properties_user_id", "saved_properties", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_saved_properties_user_id", table_name="saved_properties")
    op.drop_table("saved_properties")
    op.drop_table("provider_status")
    op.drop_index("ix_provider_cache_fetched_at", table_name="provider_cache")
    op.drop_index("ix_provider_cache_provider", table_name="provider_cache")
    op.drop_table("provider_cache")
