"""Ingestion: provider bundle -> validation -> persistence (with provenance) -> ingestion log."""

from __future__ import annotations

import logging
from dataclasses import asdict
from datetime import UTC, date, datetime

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.ingestion.validation import ValidationReport, validate_bars, validate_observations
from app.providers.base import Provider, ProviderBundle, ProviderError, SourceInfo
from app.providers.cnb import CNBFxProvider
from app.providers.coingecko import CoinGeckoProvider
from app.providers.demo.provider import DemoProvider
from app.providers.ecb import ECBProvider
from app.providers.eurostat import EurostatProvider
from app.providers.treasury import TreasuryProvider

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
    if bundle.real_estate:
        ids = sorted({o.region_id for o in bundle.real_estate})
        session.execute(delete(m.RealEstateObservation).where(m.RealEstateObservation.region_id.in_(ids)))
        session.execute(
            insert(m.RealEstateObservation), [{**asdict(o), "source_id": src.id} for o in bundle.real_estate]
        )
        report.accepted += len(bundle.real_estate)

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
        run.status = "ok" if report.rejected == 0 else "partial"
        run.records, run.rejected, run.message = report.accepted, report.rejected, report.summary()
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
    for pos, (name, ids) in enumerate(starters):
        wl = m.Watchlist(name=name, position=pos)
        wl.items = [m.WatchlistItem(instrument_id=i, position=j) for j, i in enumerate(ids)]
        session.add(wl)
    session.add(m.SavedComparison(name="Equities vs gold vs bitcoin", instrument_ids=["SPX", "XAU", "BTC"],
                                  range="1Y"))
    session.add(m.ResearchNote(
        instrument_id="NVDA", title="NVDA - AI capex thesis",
        body="Watch: data-centre revenue growth vs. hyperscaler capex guidance. Valuation check: P/E vs. "
             "5-year range. Next catalyst: Q3 results 19 Nov (see calendar).",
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
    return out


def refresh_real(session: Session, settings: Settings, only_stale: bool = False,
                 today: date | None = None) -> list[m.IngestionRun]:
    """Run the enabled real providers. With ``only_stale`` skip sources refreshed recently."""
    runs = []
    for p in real_providers(settings, today):
        src = session.get(m.DataSource, p.source.id)
        if only_stale and src is not None and src.last_success_at is not None and \
                (utcnow() - src.last_success_at).total_seconds() < settings.refresh_after_hours * 3600:
            continue
        runs.append(run_provider(session, p, today))
    if runs:
        from app.services.series import cache  # local import: services depend on ingestion, not vice versa
        cache.invalidate()
    return runs


def seed(session: Session, settings: Settings, today: date | None = None) -> list[m.IngestionRun]:
    # The demo dataset has a fixed as-of date; never let a machine clock behind it reject demo rows.
    runs = [run_provider(session, DemoProvider(), max(today or date.today(), DemoProvider.as_of))]
    runs += refresh_real(session, settings, today=today)
    if session.scalar(select(m.Watchlist.id).limit(1)) is None:
        seed_user_defaults(session)
    return runs
