"""Provider contract.

A provider adapter turns an external source (or the deterministic demo generator) into *normalized
records*. Adapters never touch the database; the ingestion pipeline validates and persists what
they return. This keeps provider-specific quirks in one place and makes providers swappable.
"""

from __future__ import annotations

import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, datetime

import httpx


@dataclass(frozen=True)
class SourceInfo:
    id: str
    name: str
    kind: str  # demo | official | commercial | community
    is_demo: bool
    freshness: str  # eod | delayed | realtime | periodic
    url: str | None = None
    license_note: str | None = None


@dataclass
class InstrumentRecord:
    id: str
    symbol: str
    name: str
    asset_class: str
    currency: str
    region: str
    quote_type: str = "price"
    exchange: str | None = None
    country: str | None = None
    sector: str | None = None
    description: str | None = None
    calendar: str = "weekdays"
    profile: dict = field(default_factory=dict)
    tags: list[str] = field(default_factory=list)


@dataclass
class BarRecord:
    instrument_id: str
    date: date
    close: float
    open: float | None = None
    high: float | None = None
    low: float | None = None
    volume: float | None = None


@dataclass
class IndicatorRecord:
    id: str
    name: str
    region: str
    category: str
    unit: str
    frequency: str
    description: str | None = None


@dataclass
class ObservationRecord:
    indicator_id: str
    period: date
    value: float
    released_at: date | None = None


@dataclass
class EventRecord:
    id: str
    scheduled_at: datetime
    region: str
    title: str
    kind: str
    importance: int
    indicator_id: str | None = None
    unit: str | None = None
    previous: float | None = None
    consensus: float | None = None
    actual: float | None = None
    related_instruments: list[str] = field(default_factory=list)
    notes: str | None = None


@dataclass
class NewsRecord:
    id: str
    headline: str
    summary: str
    published_at: datetime | None  # UTC; None only with published_precision "unknown"
    category: str
    source_label: str
    url: str | None = None
    related_instruments: list[str] = field(default_factory=list)
    related_indicators: list[str] = field(default_factory=list)
    related_events: list[str] = field(default_factory=list)
    facts: list[dict] = field(default_factory=list)
    interpretations: list[dict] = field(default_factory=list)
    analysis: str | None = None
    analysis_method: str | None = None
    # live-news metadata (None/empty when the provider does not supply it; never guessed)
    published_precision: str = "datetime"  # datetime | date | unknown
    author: str | None = None
    updated_at: datetime | None = None
    language: str | None = None
    topics: list[str] = field(default_factory=list)
    regions: list[str] = field(default_factory=list)
    companies: list[str] = field(default_factory=list)
    provider: str | None = None
    external_id: str | None = None
    canonical_url: str | None = None
    image_url: str | None = None
    source_tier: str | None = None
    #: provider-side labels (feed category, Finnhub category) used by the classifier; not stored
    hints: list[str] = field(default_factory=list)


@dataclass
class RegionRecord:
    id: str
    name: str
    name_local: str
    capital_city: str
    nuts_code: str | None
    population: int | None
    map_x: float
    map_y: float


@dataclass
class ReSeriesRecord:
    region_id: str  # region id, or "CZ" for national figures
    metric: str  # see models.ReSeries
    period: date
    value: float


@dataclass
class ProviderBundle:
    """Everything a provider produced in one fetch. Unused lists stay empty."""

    instruments: list[InstrumentRecord] = field(default_factory=list)
    bars: list[BarRecord] = field(default_factory=list)
    indicators: list[IndicatorRecord] = field(default_factory=list)
    observations: list[ObservationRecord] = field(default_factory=list)
    events: list[EventRecord] = field(default_factory=list)
    news: list[NewsRecord] = field(default_factory=list)
    regions: list[RegionRecord] = field(default_factory=list)
    re_series: list[ReSeriesRecord] = field(default_factory=list)
    #: official metadata of external series (identifier, name, unit, update date); app.providers.arad
    series_meta: list = field(default_factory=list)
    #: instrument id -> profile fields to merge (e.g. fundamentals from a real source). Keys listed in
    #: ``profile_removals`` are deleted first, so simulated values never survive next to real ones.
    profile_updates: dict[str, dict] = field(default_factory=dict)
    profile_removals: dict[str, list[str]] = field(default_factory=dict)
    #: instrument id -> description, when the real series is not exactly what the catalogue described
    description_updates: dict[str, str] = field(default_factory=dict)
    #: "replace": bars are the full history (default). "merge": bars extend what this same source stored
    #: before (rolling-window or day-by-day sources); a simulated series is still replaced, never mixed.
    bars_mode: str = "replace"
    #: Remarks for the ingestion log, e.g. instruments a source skipped and why.
    notes: list[str] = field(default_factory=list)
    #: "replace": news is this source's complete set (demo). "merge": upsert by id, keep earlier items, and
    #: delete this source's items older than ``news_retention_days`` (unless a user saved them).
    news_mode: str = "replace"
    news_retention_days: int | None = None


class ProviderError(RuntimeError):
    """Raised by adapters when the upstream source is unavailable or returns unusable data."""


class RateLimiter:
    """Minimal client-side limiter: enforces a minimum interval between upstream calls.

    Free public APIs typically allow a handful of requests per minute; adapters declare their own
    budget and the limiter sleeps rather than letting the upstream reject us.
    """

    def __init__(self, min_interval_seconds: float):
        self.min_interval = min_interval_seconds
        self._last = 0.0

    def wait(self) -> None:
        delta = time.monotonic() - self._last
        if delta < self.min_interval:
            time.sleep(self.min_interval - delta)
        self._last = time.monotonic()


class Provider(ABC):
    source: SourceInfo
    #: Instrument and indicator ids this provider supplies. Used to tell users, per series, when a
    #: configured real source failed and the simulated series is still being shown.
    covers_instruments: tuple[str, ...] = ()
    covers_indicators: tuple[str, ...] = ()

    @abstractmethod
    def fetch(self) -> ProviderBundle:
        """Fetch and normalize. Raise ProviderError when the source is unavailable."""


USER_AGENT = "ts-financial-intelligence/0.2"
SECRET_PARAMS = {"apikey", "api_key", "api_token", "access_key", "token", "key"}


def redact(url: httpx.URL | str) -> str:
    """URL for logs and error messages, with credentials removed: they end up in the ingestion log, which
    the UI displays."""
    u = httpx.URL(str(url))
    query = "&".join(f"{k}={'***' if k.lower() in SECRET_PARAMS else v}" for k, v in u.params.multi_items())
    return str(u.copy_with(query=None)) + (f"?{query}" if query else "")


class HttpProvider(Provider):
    """Shared HTTP plumbing: one client, a polite client-side rate limit, and upstream errors mapped
    to ProviderError so the pipeline can keep existing data and record the failure."""

    min_interval_seconds = 1.0
    #: Hosts treat User-Agents differently (FRED stalls unfamiliar ones, the US Treasury throttles library
    #: defaults), so an adapter can override this. It always identifies the application, never a browser.
    user_agent = USER_AGENT

    def __init__(self, timeout: float = 15.0, client: httpx.Client | None = None):
        self.client = client or httpx.Client(timeout=timeout, headers={"User-Agent": self.user_agent},
                                             follow_redirects=True)
        self.limiter = RateLimiter(self.min_interval_seconds)

    def get(self, url: str, params: dict | None = None) -> httpx.Response:
        self.limiter.wait()
        try:
            resp = self.client.get(url, params=params)
        except httpx.HTTPError as exc:
            raise ProviderError(f"{self.source.name}: request failed ({exc.__class__.__name__}: {exc})") from exc
        if resp.status_code == 429:
            raise ProviderError(f"{self.source.name}: rate limited (HTTP 429); try again later")
        if resp.status_code >= 400:
            raise ProviderError(f"{self.source.name}: HTTP {resp.status_code} for {redact(resp.request.url)}")
        return resp
