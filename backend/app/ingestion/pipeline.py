"""Ingestion: provider bundle -> validation -> persistence (with provenance) -> ingestion log."""

from __future__ import annotations

import logging
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.ingestion.validation import ValidationReport, validate_bars, validate_observations, validate_re_series
from app.providers.alphavantage import AlphaVantageProvider, UsageLedger, refresh_order
from app.providers.arad import ARADProvider
from app.providers.base import Provider, ProviderBundle, ProviderError, SourceInfo
from app.providers.bundesbank import BundesbankProvider
from app.providers.catalog import CATALOG_SOURCE, NUMERIC_PROFILE_KEYS, CatalogProvider
from app.providers.cnb import CNBFxProvider, CNBRatesProvider
from app.providers.coingecko import CoinGeckoProvider
from app.providers.czso import CZSOHousingProvider, CZSOProvider
from app.providers.demo.provider import DEMO_SOURCE, DemoProvider
from app.providers.ecb import ECBProvider
from app.providers.eurostat import EurostatProvider
from app.providers.finnhub import FINNHUB_SOURCE, FinnhubNewsProvider
from app.providers.fred import FredEnergyProvider, FredIndicesProvider, FredMacroProvider
from app.providers.indices import NikkeiProvider, StoxxProvider
from app.providers.press import OFFICIAL_PROVIDERS
from app.providers.pse import PSEProvider
from app.providers.sec import SEC_SOURCE, SECFundamentalsProvider
from app.providers.treasury import TreasuryProvider
from app.providers.twelvedata import TwelveDataProvider

log = logging.getLogger(__name__)


def utcnow() -> datetime:
    """Naive UTC timestamp (stored columns are timezone-naive UTC)."""
    return datetime.now(UTC).replace(tzinfo=None)


def _upsert_source(session: Session, src: SourceInfo) -> m.DataSource:
    row = session.get(m.DataSource, src.id)
    if row is None:
        row = m.DataSource(id=src.id)
        session.add(row)
    row.name, row.kind, row.is_demo = src.name, src.kind, src.is_demo
    row.freshness, row.url, row.license_note = src.freshness, src.url, src.license_note
    return row


def persist(session: Session, src: SourceInfo, bundle: ProviderBundle, today: date) -> ValidationReport:
    report = ValidationReport()
    source = _upsert_source(session, src)
    now = utcnow()

    for rec in bundle.instruments:
        row = session.get(m.Instrument, rec.id) or m.Instrument(id=rec.id)
        for k, v in asdict(rec).items():
            setattr(row, k, v)
        row.source_id = src.id
        row.last_updated = now
        session.add(row)
    session.flush()

    quote_types = dict(session.execute(select(m.Instrument.id, m.Instrument.quote_type)).all())
    bars = validate_bars(bundle.bars, quote_types, today, report)
    if bars:
        ids = sorted({b.instrument_id for b in bars})
        if bundle.bars_mode == "merge":
            # Extend this source's own series; anything from another source (the simulated series) is
            # dropped first, so one series still never mixes two sources.
            new_dates = {(b.instrument_id, b.date) for b in bars}
            for iid in ids:
                session.execute(delete(m.PriceBar).where(m.PriceBar.instrument_id == iid,
                                                         m.PriceBar.source_id != src.id))
            existing = set(session.execute(select(m.PriceBar.instrument_id, m.PriceBar.date)
                                           .where(m.PriceBar.instrument_id.in_(ids))).all())
            for iid, d in new_dates & existing:
                session.execute(delete(m.PriceBar).where(m.PriceBar.instrument_id == iid, m.PriceBar.date == d))
        else:
            # Providers deliver full histories for the instruments they cover: replace, don't merge,
            # so a series never mixes two sources.
            session.execute(delete(m.PriceBar).where(m.PriceBar.instrument_id.in_(ids)))
        session.execute(
            insert(m.PriceBar),
            [{**asdict(b), "source_id": src.id} for b in bars],
        )
        for iid in ids:
            inst = session.get(m.Instrument, iid)
            if inst is not None:
                inst.source_id = src.id
                inst.last_updated = now

    for iid in set(bundle.profile_updates) | set(bundle.profile_removals):
        inst = session.get(m.Instrument, iid)
        if inst is None:
            report.reject("unknown_instrument")
            continue
        prof = {k: v for k, v in (inst.profile or {}).items() if k not in bundle.profile_removals.get(iid, [])}
        prof.update(bundle.profile_updates.get(iid, {}))
        inst.profile = prof  # reassign so the JSON column is marked dirty
        report.accepted += 1
    for iid, text in bundle.description_updates.items():
        inst = session.get(m.Instrument, iid)
        if inst is not None:
            inst.description = text

    for rec in bundle.indicators:
        row = session.get(m.Indicator, rec.id) or m.Indicator(id=rec.id)
        for k, v in asdict(rec).items():
            setattr(row, k, v)
        row.source_id, row.last_updated = src.id, now
        session.add(row)
    session.flush()

    known_ind = set(session.scalars(select(m.Indicator.id)))
    obs = validate_observations(bundle.observations, known_ind, report)
    if obs:
        ids = sorted({o.indicator_id for o in obs})
        session.execute(delete(m.IndicatorObservation).where(m.IndicatorObservation.indicator_id.in_(ids)))
        session.execute(insert(m.IndicatorObservation), [{**asdict(o), "source_id": src.id} for o in obs])

    if bundle.events:
        session.execute(delete(m.EconomicEvent).where(m.EconomicEvent.source_id == src.id))
        session.execute(insert(m.EconomicEvent), [{**asdict(e), "source_id": src.id} for e in bundle.events])
        report.accepted += len(bundle.events)

    if bundle.news:
        report.accepted += persist_news(session, src, bundle, now)

    if bundle.regions:
        for r in bundle.regions:
            row = session.get(m.RealEstateRegion, r.id) or m.RealEstateRegion(id=r.id)
            for k, v in asdict(r).items():
                setattr(row, k, v)
            row.source_id = src.id
            session.add(row)
        session.flush()
    for meta in bundle.series_meta:
        row = session.get(m.SeriesMetadata, meta.indicator_id) or m.SeriesMetadata(
            indicator_id=meta.indicator_id, source_id=src.id, external_id=meta.external_id)
        for k, v in asdict(meta).items():
            if v is not None or k == "notes":  # fields not reported in this run keep their stored value
                setattr(row, k, v)
        row.source_id, row.checked_at = src.id, now
        session.add(row)

    re_rows = validate_re_series(bundle.re_series, report)
    if re_rows:
        # each (region, metric) series is replaced whole, whichever source held it before
        for rid, metric in sorted({(o.region_id, o.metric) for o in re_rows}):
            session.execute(delete(m.ReSeries).where(m.ReSeries.region_id == rid, m.ReSeries.metric == metric))
        session.execute(insert(m.ReSeries), [{**asdict(o), "source_id": src.id} for o in re_rows])

    source.last_success_at = now
    source.last_error = None
    return report


def run_provider(session: Session, provider: Provider, today: date | None = None) -> m.IngestionRun:
    """Fetch + persist one provider inside its own transaction; failures never break existing data."""
    today = today or date.today()
    run = m.IngestionRun(source_id=provider.source.id, started_at=utcnow(), status="running")
    try:
        bundle = provider.fetch()
        report = persist(session, provider.source, bundle, today)
        run.status = "ok" if report.rejected == 0 and not bundle.notes else "partial"
        run.records, run.rejected = report.accepted, report.rejected
        run.message = "; ".join([report.summary(), *bundle.notes])[:2000]
        session.add(run)
        run.finished_at = utcnow()
        session.commit()
    except (ProviderError, ValueError) as exc:
        session.rollback()
        log.warning("Provider %s failed: %s - keeping existing data", provider.source.id, exc)
        src = _upsert_source(session, provider.source)
        src.last_error = str(exc)[:500]
        run.status, run.message, run.finished_at = "failed", str(exc)[:500], utcnow()
        session.add(run)
        session.commit()
    return run


def is_seeded(session: Session) -> bool:
    return session.scalar(select(m.Instrument.id).limit(1)) is not None


def seed_user_defaults(session: Session) -> None:
    """Starter watchlists, a saved comparison and a note so the workspace is never empty."""
    session.execute(delete(m.WatchlistItem))
    session.execute(delete(m.Watchlist))
    session.execute(delete(m.SavedComparison))
    session.execute(delete(m.ResearchNote))
    starters = [
        ("Core markets", ["SPX", "NDX", "SX5E", "BTC", "XAU", "BRENT", "EURUSD", "US10Y"]),
        ("Czech focus", ["PX", "CEZ", "KOMB", "ERBAG", "MONET", "EURCZK", "CZ10Y"]),
    ]
    existing = set(session.scalars(select(m.Instrument.id)))
    for pos, (name, ids) in enumerate(starters):
        ids = [i for i in ids if i in existing]
        wl = m.Watchlist(name=name, position=pos)
        wl.items = [m.WatchlistItem(instrument_id=i, position=j) for j, i in enumerate(ids)]
        session.add(wl)
    comp = [i for i in ["SPX", "BRENT", "BTC"] if i in existing]
    if len(comp) >= 2:
        session.add(m.SavedComparison(name=" vs ".join(comp), instrument_ids=comp, range="1Y"))
    session.add(m.ResearchNote(
        instrument_id="NVDA" if "NVDA" in existing else None, title="Example research note",
        body="Write your thesis, the levels to watch and the open questions here. Notes linked to an instrument "
             "also appear on its research page.",
    ))
    session.commit()


def real_providers(settings: Settings, today: date | None = None) -> list[Provider]:
    """The enabled real-data providers, in ingestion order. Each covers a fixed set of series."""
    today = today or date.today()
    years = list(range(today.year - settings.history_years, today.year + 1))
    start = date(today.year - settings.history_years, 1, 1)
    t = settings.http_timeout_seconds
    out: list[Provider] = []
    if settings.enable_cnb_fx:
        out.append(CNBFxProvider(years, timeout=t))
    if settings.enable_ecb:
        out.append(ECBProvider(start, timeout=t))
    if settings.enable_treasury:
        out.append(TreasuryProvider(years, timeout=t))
    if settings.enable_coingecko:
        out.append(CoinGeckoProvider(timeout=t))
    if settings.enable_eurostat:
        out.append(EurostatProvider(f"{start.year}-01", timeout=max(t, 20.0)))
    if settings.enable_fred:
        out += [FredMacroProvider(start, timeout=t), FredEnergyProvider(start, timeout=t)]
    if settings.enable_licensed_indices:
        out += [FredIndicesProvider(start, timeout=t), StoxxProvider(timeout=t), NikkeiProvider(start, timeout=t)]
    if settings.enable_cnb_rates:
        out.append(CNBRatesProvider(timeout=t))
    if settings.enable_bundesbank:
        out.append(BundesbankProvider(start, timeout=t))
    if settings.enable_czso:
        out += [CZSOProvider(timeout=t), CZSOHousingProvider(timeout=max(t, 30.0))]
    return out


NEWS_COLUMNS = {c.name for c in m.NewsItem.__table__.columns}


def persist_news(session: Session, src: m.DataSource, bundle: ProviderBundle, now: datetime) -> int:
    """Classify and store news. "replace" (demo): the source's set is replaced. "merge" (live): upsert by id,
    keep the first-seen time, skip a second copy of a URL this source already stored, then drop this source's
    items older than the retention window unless a user saved them."""
    from app.services.news_classify import RuleClassifier  # local import: services depend on ingestion

    clf = RuleClassifier.from_db(session)
    rows: list[dict] = []
    for rec in bundle.news:
        c = clf.classify(rec.headline, rec.summary, hints=rec.hints, regions=rec.regions, companies=rec.companies,
                         publisher=rec.source_label, tier=rec.source_tier)
        values = {k: v for k, v in asdict(rec).items() if k in NEWS_COLUMNS}
        values.update(topics=list(dict.fromkeys([*rec.topics, *c.topics])), regions=c.regions,
                      related_instruments=list(dict.fromkeys([*rec.related_instruments, *c.instruments])),
                      related_indicators=list(dict.fromkeys([*rec.related_indicators, *c.indicators])),
                      source_tier=c.tier, retrieved_at=now, source_id=src.id)
        rows.append(values)
    if bundle.news_mode != "merge":
        session.execute(delete(m.NewsItem).where(m.NewsItem.source_id == src.id))
        session.execute(insert(m.NewsItem), [{**r, "first_seen_at": now} for r in rows])
        return len(rows)

    ids = [r["id"] for r in rows]
    existing = {n.id: n for n in session.scalars(select(m.NewsItem).where(m.NewsItem.id.in_(ids)))}
    urls = [r["canonical_url"] for r in rows if r["canonical_url"]]
    canon_owner = dict(session.execute(select(m.NewsItem.canonical_url, m.NewsItem.id).where(
        m.NewsItem.source_id == src.id, m.NewsItem.canonical_url.in_(urls))).all())
    stored = 0
    for r in rows:
        owner = canon_owner.get(r["canonical_url"]) if r["canonical_url"] else None
        if owner and owner != r["id"]:
            continue  # the same article under another provider id: one row per URL and source
        row = existing.get(r["id"])
        if row is None:
            session.add(m.NewsItem(**r, first_seen_at=now))
            if r["canonical_url"]:
                canon_owner[r["canonical_url"]] = r["id"]
        else:
            for k, v in r.items():
                if k not in ("id", "cluster_id", "story_role"):
                    setattr(row, k, v)
        stored += 1
    session.flush()
    if bundle.news_retention_days:
        cutoff = now - timedelta(days=bundle.news_retention_days)
        saved = select(m.ArticleState.article_id).where(m.ArticleState.saved.is_(True))
        old = select(m.NewsItem.id).where(
            m.NewsItem.source_id == src.id, m.NewsItem.id.not_in(saved),
            func.coalesce(m.NewsItem.published_at, m.NewsItem.first_seen_at) < cutoff)
        session.execute(delete(m.ArticleState).where(m.ArticleState.article_id.in_(old)))
        session.execute(delete(m.NewsItem).where(m.NewsItem.id.in_(old)))
    return stored


def news_providers(session: Session, settings: Settings) -> list[Provider]:
    t = max(settings.http_timeout_seconds, 20.0)
    out: list[Provider] = [cls(timeout=t) for cls in OFFICIAL_PROVIDERS] if settings.enable_press else []
    if settings.finnhub_api_key:
        last_ids: dict[str, int] = {}
        for cat, ext in session.execute(select(m.NewsItem.category, m.NewsItem.external_id).where(
                m.NewsItem.source_id == FINNHUB_SOURCE.id, m.NewsItem.external_id.is_not(None))):
            if ext and ext.isdigit():
                last_ids[cat] = max(last_ids.get(cat, 0), int(ext))
        # company news for followed US stocks (watchlists), which the market-news categories may miss
        watched = set(session.scalars(select(m.WatchlistItem.instrument_id)))
        us = [i.symbol for i in session.scalars(select(m.Instrument).where(
            m.Instrument.id.in_(watched), m.Instrument.asset_class == "equity", m.Instrument.region == "US"))]
        out.append(FinnhubNewsProvider(settings.finnhub_api_key, last_ids, sorted(us),
                                       retention_days=settings.finnhub_retention_days,
                                       timeout=settings.http_timeout_seconds))
    return out


def refresh_news(session: Session, settings: Settings, only_stale: bool = True,
                 today: date | None = None) -> list[m.IngestionRun]:
    """Poll the news sources whose last success is older than NEWS_REFRESH_MINUTES, then regroup stories."""
    runs = []
    for p in news_providers(session, settings):
        src = session.get(m.DataSource, p.source.id)
        if only_stale and src is not None and src.last_success_at is not None and \
                (utcnow() - src.last_success_at).total_seconds() < settings.news_refresh_minutes * 60:
            continue
        runs.append(run_provider(session, p, today))
    if runs:
        from app.services.news_cluster import recluster  # local import: services depend on ingestion
        recluster(session)
        session.commit()
    return runs


def reclassify_news(session: Session, days: int = 30) -> int:
    """Re-apply the current classification rules to stored live articles (no network). Provider hints are rebuilt
    from what is stored: the feed definition for official releases, Finnhub's own category for Finnhub items."""
    from app.providers.finnhub import CATEGORY_HINT
    from app.providers.press import GROUPS
    from app.services.news_classify import RuleClassifier

    feeds = {f.label: f for g in GROUPS for f in g.feeds}
    clf = RuleClassifier.from_db(session)
    since = utcnow() - timedelta(days=days)
    n = 0
    for row in session.scalars(select(m.NewsItem).where(m.NewsItem.source_id != "demo", func.coalesce(
            m.NewsItem.published_at, m.NewsItem.first_seen_at) >= since)):
        feed = feeds.get(row.source_label) if row.provider == "rss" else None
        hints = list(feed.hints) if feed else [CATEGORY_HINT.get(row.category, "")] if row.provider == "finnhub" else []
        c = clf.classify(row.headline, row.summary or "", hints=hints, regions=[feed.region] if feed else [],
                         companies=row.companies or [], publisher=row.source_label, tier=feed.tier if feed else None)
        base_inst = list(feed.instruments) if feed else []
        base_ind = list(feed.indicators) if feed else []
        row.topics, row.regions, row.source_tier = c.topics, c.regions, c.tier
        row.related_instruments = list(dict.fromkeys([*base_inst, *c.instruments]))
        row.related_indicators = list(dict.fromkeys([*base_ind, *c.indicators]))
        n += 1
    session.flush()
    return n


def purge_finnhub(session: Session) -> int:
    """Finnhub's terms: delete its data when the subscription ends. Run when no key is configured."""
    ids = select(m.NewsItem.id).where(m.NewsItem.source_id == FINNHUB_SOURCE.id)
    session.execute(delete(m.ArticleState).where(m.ArticleState.article_id.in_(ids)))
    n = session.execute(delete(m.NewsItem).where(m.NewsItem.source_id == FINNHUB_SOURCE.id)).rowcount or 0
    session.commit()
    return n


def arad_provider(session: Session, settings: Settings) -> ARADProvider:
    """Knows what is stored, so a refresh downloads data only when ARAD reports a newer update."""
    known = {r.external_id: r.update_date for r in session.scalars(
        select(m.SeriesMetadata).where(m.SeriesMetadata.source_id == "cnb_arad")) if r.update_date}
    have = set(session.scalars(select(m.IndicatorObservation.indicator_id).where(
        m.IndicatorObservation.source_id == "cnb_arad").distinct()))
    # /indicators and /data can take a minute to answer, so ARAD gets a longer timeout than other providers.
    return ARADProvider(settings.cnb_arad_api_key, known, have, timeout=max(settings.http_timeout_seconds, 90.0))


def alpha_vantage_provider(session: Session, settings: Settings, today: date | None = None) -> Provider | None:
    """Built per run: it needs the stalest-first order and the shared daily request budget."""
    if not settings.alpha_vantage_api_key or settings.twelve_data_api_key:
        return None  # price fallback only: with a Twelve Data key, Twelve Data supplies stock prices
    today = today or date.today()
    from app.config import BACKEND_DIR

    ids = list(AlphaVantageProvider.covers_instruments)
    insts = {i.id: i for i in session.scalars(select(m.Instrument).where(m.Instrument.id.in_(ids)))}
    last = {i: (insts[i].last_updated if i in insts and insts[i].source_id == "alphavantage" else None) for i in ids}
    return AlphaVantageProvider(
        settings.alpha_vantage_api_key,
        UsageLedger(BACKEND_DIR / "data" / "alphavantage_usage.json", settings.alpha_vantage_daily_limit),
        refresh_order([i for i in ids if i in insts], last),
        date(today.year - settings.history_years, 1, 1),
        {i: insts[i].currency for i in insts},
        timeout=settings.http_timeout_seconds,
        simulated_profile_ids={i for i, x in insts.items() if not (x.profile or {}).get("fundamentals_source")},
    )


def refresh_real(session: Session, settings: Settings, only_stale: bool = False,
                 today: date | None = None) -> list[m.IngestionRun]:
    """Run the enabled real providers. With ``only_stale`` skip sources refreshed recently."""
    runs = []
    providers = real_providers(settings, today)
    if settings.enable_pse:
        # day-by-day source: only fetch trading days after the last one stored from the PSE
        have = session.scalar(select(func.max(m.PriceBar.date)).where(m.PriceBar.source_id == "pse"))
        providers.append(PSEProvider(date((today or date.today()).year - settings.history_years, 1, 1), have,
                                     timeout=settings.http_timeout_seconds))
    if settings.twelve_data_api_key:
        ids = list(TwelveDataProvider.covers_instruments)
        insts = {i.id: i for i in session.scalars(select(m.Instrument).where(m.Instrument.id.in_(ids)))}
        have = dict(session.execute(
            select(m.PriceBar.instrument_id, func.max(m.PriceBar.date))
            .where(m.PriceBar.source_id == "twelvedata").group_by(m.PriceBar.instrument_id)).all())
        providers.append(TwelveDataProvider(settings.twelve_data_api_key,
                                            date((today or date.today()).year - settings.history_years, 1, 1),
                                            have, {i: insts[i].currency for i in insts},
                                            timeout=settings.http_timeout_seconds,
                                            simulated_profile_ids={
                                                i for i, x in insts.items()
                                                if not (x.profile or {}).get("fundamentals_source")}))
    av = alpha_vantage_provider(session, settings, today)
    if av is not None:
        providers.append(av)
    if settings.cnb_arad_api_key:
        providers.append(arad_provider(session, settings))
    for p in providers:
        src = session.get(m.DataSource, p.source.id)
        if only_stale and src is not None and src.last_success_at is not None and \
                (utcnow() - src.last_success_at).total_seconds() < settings.refresh_after_hours * 3600:
            continue
        runs.append(run_provider(session, p, today))
    if settings.enable_sec:
        # after the price sources: fundamentals attach only to instruments whose price is now real
        src = session.get(m.DataSource, SEC_SOURCE.id)
        fresh = only_stale and src is not None and src.last_success_at is not None and \
            (utcnow() - src.last_success_at).total_seconds() < settings.refresh_after_hours * 3600
        real = {i for i, s in session.execute(select(m.PriceBar.instrument_id, m.PriceBar.source_id).distinct())
                if s not in ("demo",)}
        if not fresh:
            runs.append(run_provider(session, SECFundamentalsProvider(real, timeout=settings.http_timeout_seconds),
                                     today))
    runs += refresh_news(session, settings, only_stale=only_stale)
    if runs:
        from app.services.series import cache  # local import: services depend on ingestion, not vice versa
        cache.invalidate()
    return runs


def covered_ids(settings: Settings) -> tuple[set[str], set[str]]:
    """Instruments and indicators that an enabled real source supplies."""
    from app.services.coverage import catalogue  # local import: coverage imports the providers

    inst, ind = set(), set()
    for c in catalogue(settings):
        if c["enabled"]:
            inst.update(c["instruments"])
            ind.update(c["indicators"])
    return inst, ind


def seed(session: Session, settings: Settings, today: date | None = None) -> list[m.IngestionRun]:
    runs = []
    if settings.demo_data:
        # The demo dataset has a fixed as-of date; never let a machine clock behind it reject demo rows.
        runs.append(run_provider(session, DemoProvider(), max(today or date.today(), DemoProvider.as_of)))
    else:
        runs.append(run_provider(session, CatalogProvider(*covered_ids(settings)), today))
    runs += refresh_real(session, settings, today=today)
    if session.scalar(select(m.Watchlist.id).limit(1)) is None:
        seed_user_defaults(session)
    return runs


def has_demo_data(session: Session) -> bool:
    return session.scalar(select(m.DataSource.id).where(m.DataSource.id == DEMO_SOURCE.id)) is not None


def purge_demo(session: Session, settings: Settings) -> dict[str, int]:
    """Remove every simulated row, and every instrument/indicator no enabled real source covers.

    Watchlist entries for removed instruments go with them (cascade), notes keep their text but lose the link,
    saved comparisons drop the removed ids. Instruments that a real source covers but that have no real data
    yet stay, attached to the reference catalogue, so they fill in on the next successful fetch.
    """
    demo = DEMO_SOURCE.id
    counts: dict[str, int] = {}

    def gone(stmt, key):
        counts[key] = session.execute(stmt).rowcount or 0

    gone(delete(m.PriceBar).where(m.PriceBar.source_id == demo), "price_bars")
    gone(delete(m.IndicatorObservation).where(m.IndicatorObservation.source_id == demo), "indicator_observations")
    gone(delete(m.EconomicEvent).where(m.EconomicEvent.source_id == demo), "events")
    gone(delete(m.NewsItem).where(m.NewsItem.source_id == demo), "news")
    gone(delete(m.ReSeries).where(m.ReSeries.source_id == demo), "re_series")
    gone(delete(m.RealEstateRegion).where(m.RealEstateRegion.source_id == demo), "re_regions")

    inst_ok, ind_ok = covered_ids(settings)
    _upsert_source(session, CATALOG_SOURCE)
    with_bars = set(session.scalars(select(m.PriceBar.instrument_id).distinct()))
    removed = [i for i in session.scalars(select(m.Instrument)) if i.id not in with_bars and i.id not in inst_ok]
    removed_ids = [i.id for i in removed]
    # explicit, so it does not depend on the database enforcing ON DELETE rules
    session.execute(delete(m.WatchlistItem).where(m.WatchlistItem.instrument_id.in_(removed_ids)))
    for note in session.scalars(select(m.ResearchNote).where(m.ResearchNote.instrument_id.in_(removed_ids))):
        note.instrument_id = None
    for inst in removed:
        session.delete(inst)
    counts["instruments"] = len(removed)
    for inst in session.scalars(select(m.Instrument)):
        if inst.source_id == demo:
            inst.source_id = CATALOG_SOURCE.id
        prof = inst.profile or {}
        if not prof.get("fundamentals_source"):
            inst.profile = {k: v for k, v in prof.items() if k not in NUMERIC_PROFILE_KEYS}
    with_obs = set(session.scalars(select(m.IndicatorObservation.indicator_id).distinct()))
    dropped = [i for i in session.scalars(select(m.Indicator)) if i.id not in with_obs and i.id not in ind_ok]
    for ind in dropped:
        session.delete(ind)
    counts["indicators"] = len(dropped)
    for ind in session.scalars(select(m.Indicator)):
        if ind.source_id == demo:
            ind.source_id = CATALOG_SOURCE.id
    session.flush()

    remaining = set(session.scalars(select(m.Instrument.id)))
    for comp in session.scalars(select(m.SavedComparison)):
        ids = [i for i in (comp.instrument_ids or []) if i in remaining]
        if ids != comp.instrument_ids:
            comp.instrument_ids = ids
    gone(delete(m.IngestionRun).where(m.IngestionRun.source_id == demo), "ingestion_runs")
    gone(delete(m.DataSource).where(m.DataSource.id == demo), "sources")
    session.commit()
    from app.services.series import cache  # local import: services depend on ingestion, not vice versa

    cache.invalidate()
    return counts

