"""real-estate series: one row per region, metric and period

Official property statistics come at different cadences (annual prices per m2, a quarterly index,
annual wages) and without rents, so the fixed quarterly price/rent/wage row is replaced by a narrow
series table. ``region_id`` is a region id or ``CZ`` for national figures.

Revision ID: 0003
Revises: 0002
Create Date: 2026-10-25 10:00:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("re_observations")
    op.create_table(
        "re_series",
        sa.Column("region_id", sa.String(length=16), nullable=False),
        sa.Column("metric", sa.String(length=24), nullable=False),
        sa.Column("period", sa.Date(), nullable=False),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("source_id", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"]),
        sa.PrimaryKeyConstraint("region_id", "metric", "period"),
    )


def downgrade() -> None:
    op.drop_table("re_series")
    op.create_table(
        "re_observations",
        sa.Column("region_id", sa.String(length=16), nullable=False),
        sa.Column("period", sa.Date(), nullable=False),
        sa.Column("price_per_m2", sa.Float(), nullable=False),
        sa.Column("rent_per_m2", sa.Float(), nullable=False),
        sa.Column("avg_gross_wage", sa.Float(), nullable=False),
        sa.Column("source_id", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["region_id"], ["re_regions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["source_id"], ["data_sources.id"]),
        sa.PrimaryKeyConstraint("region_id", "period"),
    )
