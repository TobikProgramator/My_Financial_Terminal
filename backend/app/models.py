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
    __tablename__ = "news_items"

    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    headline: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text)
    published_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    # macro | equities | crypto | commodities | fx | rates | real_estate
    category: Mapped[str] = mapped_column(String(16))
    source_label: Mapped[str] = mapped_column(String(120))
    url: Mapped[str | None] = mapped_column(String(255), nullable=True)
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
