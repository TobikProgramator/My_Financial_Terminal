"""Persistence model.

Every market-data row carries a ``source_id`` so provenance survives all the way to the UI.
User-owned state (watchlists, saved comparisons, notes) lives in separate tables and is never
touched by data ingestion.
"""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class DataSource(Base):
    __tablename__ = "data_sources"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    # demo | official | commercial | community
    kind: Mapped[str] = mapped_column(String(16))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    license_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # eod | delayed | realtime | periodic
    freshness: Mapped[str] = mapped_column(String(16), default="eod")
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class Instrument(Base):
    __tablename__ = "instruments"

    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    symbol: Mapped[str] = mapped_column(String(24))
    name: Mapped[str] = mapped_column(String(120))
    # index | equity | etf | crypto | commodity | fx | rate
    asset_class: Mapped[str] = mapped_column(String(16), index=True)
    # price | yield  -- yields are compared in basis points, never as % returns
    quote_type: Mapped[str] = mapped_column(String(8), default="price")
    currency: Mapped[str] = mapped_column(String(8))
    exchange: Mapped[str | None] = mapped_column(String(32), nullable=True)
    region: Mapped[str] = mapped_column(String(16))
    country: Mapped[str | None] = mapped_column(String(8), nullable=True)
    sector: Mapped[str | None] = mapped_column(String(48), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # trading calendar: "weekdays" or "daily" (crypto)
    calendar: Mapped[str] = mapped_column(String(8), default="weekdays")
    profile: Mapped[dict] = mapped_column(JSON, default=dict)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))
    last_updated: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    source: Mapped[DataSource] = relationship()


class PriceBar(Base):
    __tablename__ = "price_bars"

    instrument_id: Mapped[str] = mapped_column(
        ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True
    )
    date: Mapped[date] = mapped_column(Date, primary_key=True)
    open: Mapped[float | None] = mapped_column(Float, nullable=True)
    high: Mapped[float | None] = mapped_column(Float, nullable=True)
    low: Mapped[float | None] = mapped_column(Float, nullable=True)
    close: Mapped[float] = mapped_column(Float)
    volume: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))


class Indicator(Base):
    __tablename__ = "indicators"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    region: Mapped[str] = mapped_column(String(16))
    # inflation | growth | labour | policy | housing | sentiment
    category: Mapped[str] = mapped_column(String(16))
    unit: Mapped[str] = mapped_column(String(24))
    # M | Q | D (policy rates are stored as step series at decision dates)
    frequency: Mapped[str] = mapped_column(String(2))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))
    last_updated: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class IndicatorObservation(Base):
    __tablename__ = "indicator_observations"

    indicator_id: Mapped[str] = mapped_column(
        ForeignKey("indicators.id", ondelete="CASCADE"), primary_key=True
    )
    period: Mapped[date] = mapped_column(Date, primary_key=True)
    value: Mapped[float] = mapped_column(Float)
    released_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))


class EconomicEvent(Base):
    __tablename__ = "economic_events"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    scheduled_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    region: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(160))
    # data_release | rate_decision | speech | auction
    kind: Mapped[str] = mapped_column(String(16))
    importance: Mapped[int] = mapped_column(Integer, default=2)
    indicator_id: Mapped[str | None] = mapped_column(ForeignKey("indicators.id"), nullable=True)
    unit: Mapped[str | None] = mapped_column(String(24), nullable=True)
    previous: Mapped[float | None] = mapped_column(Float, nullable=True)
    consensus: Mapped[float | None] = mapped_column(Float, nullable=True)
    actual: Mapped[float | None] = mapped_column(Float, nullable=True)
    related_instruments: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))


class NewsItem(Base):
    """A news article or official release, normalised across providers.

    ``published_at`` is the publisher's own time (UTC); ``published_precision`` says how much of it is known
    ("datetime", "date" when the source gives only a day, "unknown" when it gives none, in which case
    ``published_at`` is NULL). ``retrieved_at`` is when this application last fetched it.
    """

    __tablename__ = "news_items"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    headline: Mapped[str] = mapped_column(String(300))
    summary: Mapped[str] = mapped_column(Text)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)
    # macro | equities | crypto | commodities | fx | rates | real_estate (legacy single category)
    category: Mapped[str] = mapped_column(String(16))
    source_label: Mapped[str] = mapped_column(String(120))  # publisher
    url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    related_instruments: Mapped[list] = mapped_column(JSON, default=list)
    related_indicators: Mapped[list] = mapped_column(JSON, default=list)
    related_events: Mapped[list] = mapped_column(JSON, default=list)
    # Fact *specifications*; values are computed from stored data at read time so they always agree
    # with the charts.
    facts: Mapped[list] = mapped_column(JSON, default=list)
    # [{"text": ..., "attributed_to": ...}]
    interpretations: Mapped[list] = mapped_column(JSON, default=list)
    analysis: Mapped[str | None] = mapped_column(Text, nullable=True)
    analysis_method: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))
    # normalised article metadata (live news); NULL when the provider does not supply it
    published_precision: Mapped[str] = mapped_column(String(8), default="datetime")
    author: Mapped[str | None] = mapped_column(String(200), nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # publisher's update time
    retrieved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # our last fetch
    first_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # our first fetch
    language: Mapped[str | None] = mapped_column(String(8), nullable=True)
    topics: Mapped[list] = mapped_column(JSON, default=list)
    regions: Mapped[list] = mapped_column(JSON, default=list)
    companies: Mapped[list] = mapped_column(JSON, default=list)  # as named by the provider (tickers, names)
    provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    canonical_url: Mapped[str | None] = mapped_column(String(1000), nullable=True, index=True)
    image_url: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    source_tier: Mapped[str | None] = mapped_column(String(16), nullable=True)  # primary | established | specialist
    cluster_id: Mapped[str | None] = mapped_column(String(48), nullable=True, index=True)
    story_role: Mapped[str | None] = mapped_column(String(16), nullable=True)  # primary | follow_up | commentary | copy


class RealEstateRegion(Base):
    __tablename__ = "re_regions"

    id: Mapped[str] = mapped_column(String(16), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    name_local: Mapped[str] = mapped_column(String(80))
    nuts_code: Mapped[str | None] = mapped_column(String(8), nullable=True)
    capital_city: Mapped[str] = mapped_column(String(48))
    population: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # schematic map position (0..100) for the regional grid map
    map_x: Mapped[float] = mapped_column(Float, default=0)
    map_y: Mapped[float] = mapped_column(Float, default=0)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))


class ReSeries(Base):
    """One real-estate statistic for a region (or ``CZ``, national) and period.

    Metrics: ``flat_price_m2`` / ``house_price_m2`` (CZK per m2, annual), ``flat_index`` (2015 = 100,
    quarterly), ``wage`` (average gross monthly wage, CZK, annual), ``hpi`` (national house price index,
    2015 = 100, quarterly). Periods are the first day of the year or quarter.
    """

    __tablename__ = "re_series"

    region_id: Mapped[str] = mapped_column(String(16), primary_key=True)
    metric: Mapped[str] = mapped_column(String(24), primary_key=True)
    period: Mapped[date] = mapped_column(Date, primary_key=True)
    value: Mapped[float] = mapped_column(Float)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))


class IngestionRun(Base):
    __tablename__ = "ingestion_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))
    started_at: Mapped[datetime] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[str] = mapped_column(String(12))  # ok | failed | partial
    records: Mapped[int] = mapped_column(Integer, default=0)
    rejected: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)


# --- user state & authentication ----------------------------------------------------------------


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    google_id: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=True)
    name: Mapped[str] = mapped_column(String(160))
    picture: Mapped[str | None] = mapped_column(String(512), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    last_login_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    preferences: Mapped["UserPreferences"] = relationship(
        back_populates="user", cascade="all, delete-orphan", uselist=False
    )
    sessions: Mapped[list["UserSession"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    watchlists: Mapped[list["Watchlist"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    saved_properties: Mapped[list["SavedProperty"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    comparisons: Mapped[list["SavedComparison"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    notes: Mapped[list["ResearchNote"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    chart_layouts: Mapped[list["ChartLayout"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class UserPreferences(Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    display_currency: Mapped[str] = mapped_column(String(8), default="CZK")
    preferred_region: Mapped[str] = mapped_column(String(16), default="Czechia")
    default_landing_page: Mapped[str] = mapped_column(String(32), default="/")
    default_timeframe: Mapped[str] = mapped_column(String(8), default="1Y")
    chart_style: Mapped[str] = mapped_column(String(16), default="line")
    dashboard_layout: Mapped[list] = mapped_column(JSON, default=list)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped[User] = relationship(back_populates="preferences")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    user: Mapped[User] = relationship(back_populates="sessions")


class Watchlist(Base):
    __tablename__ = "watchlists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    user: Mapped[User | None] = relationship(back_populates="watchlists")
    items: Mapped[list["WatchlistItem"]] = relationship(
        back_populates="watchlist",
        cascade="all, delete-orphan",
        order_by="WatchlistItem.position",
    )


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"
    __table_args__ = (UniqueConstraint("watchlist_id", "instrument_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    watchlist_id: Mapped[int] = mapped_column(ForeignKey("watchlists.id", ondelete="CASCADE"))
    instrument_id: Mapped[str] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer, default=0)
    added_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    watchlist: Mapped[Watchlist] = relationship(back_populates="items")


class SavedComparison(Base):
    __tablename__ = "saved_comparisons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(80))
    instrument_ids: Mapped[list] = mapped_column(JSON)
    range: Mapped[str] = mapped_column(String(8), default="1Y")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    user: Mapped[User | None] = relationship(back_populates="comparisons")


class ResearchNote(Base):
    __tablename__ = "research_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    instrument_id: Mapped[str | None] = mapped_column(
        ForeignKey("instruments.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())

    user: Mapped[User | None] = relationship(back_populates="notes")


class ChartLayout(Base):
    """A user's drawings and annotations on one instrument's chart. Guests are keyed by guest_id (a cookie).

    Anchors are stored in chart coordinates (unix time, price in the instrument's quote units), so
    drawings stay put across ranges, intervals and chart types. ``revision`` guards against two tabs
    silently overwriting each other.
    """

    __tablename__ = "chart_layouts"
    __table_args__ = (
        UniqueConstraint("user_id", "instrument_id", name="uq_chart_layout"),
        UniqueConstraint("guest_id", "instrument_id", name="uq_chart_layout_guest"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    guest_id: Mapped[str | None] = mapped_column(String(36), nullable=True, index=True)
    instrument_id: Mapped[str] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    drawings: Mapped[list] = mapped_column(JSON, default=list)
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now(), onupdate=func.now())

    user: Mapped[User | None] = relationship(back_populates="chart_layouts")


class ProviderCache(Base):
    """Cached response of an on-demand provider (listing searches and details), shared by all users.

    Keyed by a hash of endpoint + canonical query, so identical searches reuse one upstream request.
    """

    __tablename__ = "provider_cache"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    provider: Mapped[str] = mapped_column(String(32), index=True)
    endpoint: Mapped[str] = mapped_column(String(32))
    params: Mapped[dict] = mapped_column(JSON)
    payload: Mapped[dict] = mapped_column(JSON)
    fetched_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class ProviderStatus(Base):
    """Connection state and quota of an on-demand provider, updated from every response (no extra calls)."""

    __tablename__ = "provider_status"

    provider: Mapped[str] = mapped_column(String(32), primary_key=True)
    state: Mapped[str] = mapped_column(String(24), default="unknown")  # ok | unauthorized | quota_exceeded | ...
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_error_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    quota_limit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quota_remaining: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quota_reset_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    quota_observed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    plan_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    plan_history_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # last /v1/me
    month: Mapped[str | None] = mapped_column(String(7), nullable=True)  # "2026-10"
    requests_made: Mapped[int] = mapped_column(Integer, default=0)  # upstream requests this month, this app


class SavedProperty(Base):
    """A listing a user bookmarked, with the few fields shown in the list as they were when saved."""

    __tablename__ = "saved_properties"
    __table_args__ = (UniqueConstraint("user_id", "offer_id", name="uq_saved_property"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    offer_id: Mapped[str] = mapped_column(String(128))
    offer_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    title: Mapped[str | None] = mapped_column(String(300), nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    price_total: Mapped[float | None] = mapped_column(Float, nullable=True)
    living_area: Mapped[float | None] = mapped_column(Float, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")
    saved_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())

    user: Mapped[User | None] = relationship(back_populates="saved_properties")


class SeriesMetadata(Base):
    """Official metadata of an indicator that mirrors an external series (e.g. a ČNB ARAD indicator)."""

    __tablename__ = "series_metadata"

    indicator_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_sources.id"))
    external_id: Mapped[str] = mapped_column(String(64))
    official_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    unit_multiplier: Mapped[str | None] = mapped_column(String(32), nullable=True)
    frequency: Mapped[str | None] = mapped_column(String(32), nullable=True)
    update_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # published by the source
    data_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    data_to: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="ok")  # ok | unavailable | incompatible
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # our last retrieval


class ArticleState(Base):
    """A user's own marks on an article: saved, read, hidden, note. Guests share user_id NULL."""

    __tablename__ = "article_states"
    __table_args__ = (UniqueConstraint("user_id", "article_id", name="uq_article_state"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    article_id: Mapped[str] = mapped_column(ForeignKey("news_items.id", ondelete="CASCADE"), index=True)
    saved: Mapped[bool] = mapped_column(Boolean, default=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class NewsPreferences(Base):
    """Feed preferences: followed topics and regions, default sort, amount of context shown."""

    __tablename__ = "news_preferences"
    __table_args__ = (UniqueConstraint("user_id", name="uq_news_preferences"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    followed_topics: Mapped[list] = mapped_column(JSON, default=list)
    followed_regions: Mapped[list] = mapped_column(JSON, default=list)
    default_sort: Mapped[str] = mapped_column(String(16), default="relevance")
    context_level: Mapped[str] = mapped_column(String(16), default="standard")  # compact | standard | full
    prioritise_watchlist: Mapped[bool] = mapped_column(Boolean, default=True)


class SavedFeed(Base):
    """A named set of feed filters."""

    __tablename__ = "saved_feeds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    filters: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
