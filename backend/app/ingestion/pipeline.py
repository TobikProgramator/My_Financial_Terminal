"""Ingestion: provider bundle -> validation -> persistence (with provenance) -> ingestion log."""

from __future__ import annotations

import logging
from dataclasses import asdict
from datetime import UTC, date, datetime

from sqlalchemy import delete, func, insert, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.ingestion.validation import ValidationReport, validate_bars, validate_observations, validate_re_series
from app.providers.alphavantage import AlphaVantageProvider, UsageLedger, refresh_order
from app.providers.base import Provider, ProviderBundle, ProviderError, SourceInfo
from app.providers.bundesbank import BundesbankProvider
from app.providers.catalog import CATALOG_SOURCE, NUMERIC_PROFILE_KEYS, CatalogProvider
from app.providers.cnb import CNBFxProvider, CNBRatesProvider
from app.providers.coingecko import CoinGeckoProvider
from app.providers.czso import CZSOHousingProvider, CZSOProvider
from app.providers.demo.provider import DEMO_SOURCE, DemoProvider
from app.providers.ecb import ECBProvider
from app.providers.eurostat import EurostatProvider
from app.providers.fred import FredEnergyProvider, FredIndicesProvider, FredMacroProvider
from app.providers.indices import NikkeiProvider, StoxxProvider
from app.providers.press import PressReleaseProvider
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
        session.execute(delete(m.NewsItem).where(m.NewsItem.source_id == src.id))
        session.execute(insert(m.NewsItem), [{**asdict(n), "source_id": src.id} for n in bundle.news])
        report.accepted += len(bundle.news)

    if bundle.regions:
        for r in bundle.regions:
            row = session.get(m.RealEstateRegion, r.id) or m.RealEstateRegion(id=r.id)
            for k, v in asdict(r).items():
                setattr(row, k, v)
            row.source_id = src.id
            session.add(row)
        session.flush()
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
    if settings.enable_press:
        out.append(PressReleaseProvider(timeout=t))
    return out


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

