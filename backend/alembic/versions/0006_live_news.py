"""live news: normalised article metadata, user article states, news preferences, saved feeds

Revision ID: 0006
Revises: 0005
Create Date: 2026-10-25 17:00:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW_COLUMNS = [
    sa.Column("published_precision", sa.String(length=8), nullable=False, server_default="datetime"),
    sa.Column("author", sa.String(length=200), nullable=True),
    sa.Column("updated_at", sa.DateTime(), nullable=True),
    sa.Column("retrieved_at", sa.DateTime(), nullable=True),
    sa.Column("first_seen_at", sa.DateTime(), nullable=True),
    sa.Column("language", sa.String(length=8), nullable=True),
    sa.Column("topics", sa.JSON(), nullable=True),
    sa.Column("regions", sa.JSON(), nullable=True),
    sa.Column("companies", sa.JSON(), nullable=True),
    sa.Column("provider", sa.String(length=32), nullable=True),
    sa.Column("external_id", sa.String(length=64), nullable=True),
    sa.Column("canonical_url", sa.String(length=1000), nullable=True),
    sa.Column("image_url", sa.String(length=1000), nullable=True),
    sa.Column("source_tier", sa.String(length=16), nullable=True),
    sa.Column("cluster_id", sa.String(length=48), nullable=True),
    sa.Column("story_role", sa.String(length=16), nullable=True),
]


def upgrade() -> None:
    with op.batch_alter_table("news_items", recreate="auto") as b:
        b.alter_column("published_at", existing_type=sa.DateTime(), nullable=True)
        b.alter_column("headline", existing_type=sa.String(length=200), type_=sa.String(length=300))
        b.alter_column("url", existing_type=sa.String(length=255), type_=sa.String(length=1000))
        for c in NEW_COLUMNS:
            b.add_column(c)
        b.create_index("ix_news_items_canonical_url", ["canonical_url"])
        b.create_index("ix_news_items_cluster_id", ["cluster_id"])

    op.create_table(
        "article_states",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("article_id", sa.String(length=48), nullable=False),
        sa.Column("saved", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("read_at", sa.DateTime(), nullable=True),
        sa.Column("hidden", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("note", sa.Text(), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["article_id"], ["news_items.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "article_id", name="uq_article_state"),
    )
    op.create_index("ix_article_states_user_id", "article_states", ["user_id"])
    op.create_index("ix_article_states_article_id", "article_states", ["article_id"])
    op.create_table(
        "news_preferences",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("followed_topics", sa.JSON(), nullable=True),
        sa.Column("followed_regions", sa.JSON(), nullable=True),
        sa.Column("default_sort", sa.String(length=16), nullable=False, server_default="relevance"),
        sa.Column("context_level", sa.String(length=16), nullable=False, server_default="standard"),
        sa.Column("prioritise_watchlist", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", name="uq_news_preferences"),
    )
    op.create_table(
        "saved_feeds",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("filters", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("(CURRENT_TIMESTAMP)"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_saved_feeds_user_id", "saved_feeds", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_saved_feeds_user_id", table_name="saved_feeds")
    op.drop_table("saved_feeds")
    op.drop_table("news_preferences")
    op.drop_index("ix_article_states_article_id", table_name="article_states")
    op.drop_index("ix_article_states_user_id", table_name="article_states")
    op.drop_table("article_states")
    with op.batch_alter_table("news_items", recreate="auto") as b:
        b.drop_index("ix_news_items_cluster_id")
        b.drop_index("ix_news_items_canonical_url")
        for c in reversed(NEW_COLUMNS):
            b.drop_column(c.name)
        b.alter_column("url", existing_type=sa.String(length=1000), type_=sa.String(length=255))
        b.alter_column("headline", existing_type=sa.String(length=300), type_=sa.String(length=200))
        b.alter_column("published_at", existing_type=sa.DateTime(), nullable=False)
