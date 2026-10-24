"""add user accounts, sessions, preferences, and data ownership

Revision ID: 0002
Revises: 0001
Create Date: 2026-10-24 23:30:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("google_id", sa.String(length=128), nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("name", sa.String(length=160), nullable=False),
        sa.Column("picture", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.Column("last_login_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_users_google_id"), ["google_id"], unique=True)
        batch_op.create_index(batch_op.f("ix_users_email"), ["email"], unique=True)

    op.create_table(
        "user_preferences",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("display_currency", sa.String(length=8), nullable=False, server_default="CZK"),
        sa.Column("preferred_region", sa.String(length=16), nullable=False, server_default="Czechia"),
        sa.Column("default_landing_page", sa.String(length=32), nullable=False, server_default="/"),
        sa.Column("default_timeframe", sa.String(length=8), nullable=False, server_default="1Y"),
        sa.Column("chart_style", sa.String(length=16), nullable=False, server_default="line"),
        sa.Column("dashboard_layout", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id"),
    )

    op.create_table(
        "user_sessions",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("user_sessions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_user_sessions_user_id"), ["user_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_user_sessions_expires_at"), ["expires_at"], unique=False)

    with op.batch_alter_table("watchlists", schema=None) as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.String(length=36), nullable=True))
        batch_op.create_index(batch_op.f("ix_watchlists_user_id"), ["user_id"], unique=False)
        batch_op.create_foreign_key("fk_watchlists_user_id", "users", ["user_id"], ["id"], ondelete="CASCADE")

    with op.batch_alter_table("saved_comparisons", schema=None) as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.String(length=36), nullable=True))
        batch_op.create_index(batch_op.f("ix_saved_comparisons_user_id"), ["user_id"], unique=False)
        batch_op.create_foreign_key("fk_saved_comparisons_user_id", "users", ["user_id"], ["id"], ondelete="CASCADE")

    with op.batch_alter_table("research_notes", schema=None) as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.String(length=36), nullable=True))
        batch_op.create_index(batch_op.f("ix_research_notes_user_id"), ["user_id"], unique=False)
        batch_op.create_foreign_key("fk_research_notes_user_id", "users", ["user_id"], ["id"], ondelete="CASCADE")


def downgrade() -> None:
    with op.batch_alter_table("research_notes", schema=None) as batch_op:
        batch_op.drop_constraint("fk_research_notes_user_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_research_notes_user_id"))
        batch_op.drop_column("user_id")

    with op.batch_alter_table("saved_comparisons", schema=None) as batch_op:
        batch_op.drop_constraint("fk_saved_comparisons_user_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_saved_comparisons_user_id"))
        batch_op.drop_column("user_id")

    with op.batch_alter_table("watchlists", schema=None) as batch_op:
        batch_op.drop_constraint("fk_watchlists_user_id", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_watchlists_user_id"))
        batch_op.drop_column("user_id")

    with op.batch_alter_table("user_sessions", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_user_sessions_expires_at"))
        batch_op.drop_index(batch_op.f("ix_user_sessions_user_id"))

    op.drop_table("user_sessions")
    op.drop_table("user_preferences")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_users_email"))
        batch_op.drop_index(batch_op.f("ix_users_google_id"))

    op.drop_table("users")
