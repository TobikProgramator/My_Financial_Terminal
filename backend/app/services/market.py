"""Instrument directory, summaries and asset-research detail."""

from __future__ import annotations

import math
from collections.abc import Iterable
from datetime import date

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services import analytics as an
from app.services.series import Series, cache

ASSET_CLASS_LABELS = {
    "index": "Equity indices",
    "equity": "Stocks",
    "etf": "ETFs",
    "crypto": "Crypto",
    "commodity": "Commodities",
    "fx": "Currencies",
    "rate": "Rates",
}
ASSET_CLASS_ORDER = list(ASSET_CLASS_LABELS)


def _iso_or_none(d) -> str | None:
    return d.isoformat() if d else None

def _num(x: float | None, nd: int = 6) -> float | None:
    if x is None:
        return None
    if isinstance(x, float) and not math.isfinite(x):
        return None
    return round(float(x), nd)


def sources(session: Session) -> dict[str, m.DataSource]:
    return {s.id: s for s in session.scalars(select(m.DataSource))}


# Days a series may lag today before a non-demo source is flagged stale. Daily data allows a long
# weekend; periodic (monthly/quarterly) statistics are measured against their release cadence.
STALE_AFTER_DAYS = {"realtime": 1, "delayed": 2, "eod": 4, "periodic": 45}
# Periodic statistics are dated by the *start* of the period they describe and are published weeks or
# months later, so their age is judged against their frequency: a quarterly figure dated 1 April is
# current until the next quarter is due (~7 months later), a monthly one for ~3 months.
STALE_AFTER_DAYS_BY_FREQUENCY = {"M": 100, "Q": 230}
# Sources whose publication lag is longer than their nominal cadence suggests.
STALE_AFTER_DAYS_BY_SOURCE = {
    "fred_markets": 12,  # EIA spot prices: weekly releases, several days behind
    "czso_housing": 460,  # land-registry price index: a quarter is published roughly three quarters later
}
UPDATE_FREQUENCY = {"realtime": "Real time", "delayed": "Delayed", "eod": "End of day", "periodic": "Periodic"}


def staleness(src: m.DataSource | None, as_of: date | None, today: date | None = None,
              frequency: str | None = None) -> dict:
    """Age of the latest observation and whether it is older than the source's cadence allows.

    Simulated data is never reported as stale: it is fixed by construction and labelled as simulated.
    """
    if src is None or as_of is None:
        return {"age_days": None, "stale": False}
    if frequency == "D" and src.last_success_at is not None:
        # Policy rates are stored as step series at the dates they changed; the last change can be months
        # old while the rate is still current. Its age is how long ago the source last confirmed it.
        as_of = max(as_of, src.last_success_at.date())
    age = ((today or date.today()) - as_of).days
    limit = STALE_AFTER_DAYS_BY_FREQUENCY.get(frequency or "") or STALE_AFTER_DAYS_BY_SOURCE.get(src.id) or \
        STALE_AFTER_DAYS.get(src.freshness, STALE_AFTER_DAYS["eod"])
    return {"age_days": age, "stale": (not src.is_demo) and age > limit}


def provenance(src: m.DataSource | None, as_of: date | None, today: date | None = None,
               frequency: str | None = None) -> dict:
    if src is None:
        return {"source_id": None, "source_name": "Unknown", "is_demo": True, "kind": "unknown",
                "freshness": None, "update_frequency": None, "as_of": as_of.isoformat() if as_of else None,
                "retrieved_at": None, "age_days": None, "stale": False, "last_error": None}
    return {
        "source_id": src.id,
        "source_name": src.name,
        "is_demo": src.is_demo,
        "kind": src.kind,
        "freshness": src.freshness,
        "update_frequency": UPDATE_FREQUENCY.get(src.freshness),
        "license_note": src.license_note,
        "url": src.url,
        # observation time (latest data point) vs retrieval time (when we last ingested the source)
        "as_of": as_of.isoformat() if as_of else None,
        "retrieved_at": src.last_success_at.isoformat() if src.last_success_at else None,
        "last_ingested_at": src.last_success_at.isoformat() if src.last_success_at else None,
        "last_error": src.last_error,
        **staleness(src, as_of, today, frequency),
    }


def freshness_of(series: Iterable[Series], srcs: dict[str, m.DataSource], today: date | None = None) -> dict:
    """The date the market data is from, and whether that is older than end-of-day data may be.

    The date is one that at least half the instruments' latest closes have reached (their lower median).
    The newest close of any single series overstated it: one fresh exchange rate labelled a month of
    unrefreshed prices as today's close. Sources that publish a few days late don't move it.
    Simulated data is never stale: it is fixed by construction and labelled as simulated.
    """
    series = list(series)
    lasts = sorted(s.last_date for s in series if s.last_date)
    if not lasts:
        return {"as_of": None, "age_days": None, "stale": False}
    as_of = lasts[(len(lasts) - 1) // 2]
    age = ((today or date.today()) - as_of).days
    real = any(s.source_id in srcs and not srcs[s.source_id].is_demo for s in series)
    return {"as_of": as_of, "age_days": age, "stale": real and age > STALE_AFTER_DAYS["eod"]}


def market_freshness(session: Session) -> dict:
    return freshness_of(cache.get_all(session).values(), sources(session))


def market_as_of(session: Session) -> date | None:
    """The newest close of any series: the "now" that splits released from upcoming events.

    Not a label for how current the prices are; that is ``market_freshness``.
    """
    lasts = [s.last_date for s in cache.get_all(session).values() if s.last_date]
    return max(lasts) if lasts else None


def fundamentals(inst: m.Instrument, last: float | None) -> dict:
    """Valuation figures derived from the latest price so they always agree with the chart."""
    p = inst.profile or {}
    out: dict = {}
    if last is None:
        return out
    if inst.asset_class == "equity":
        shares = p.get("shares_out_bn")
        mcap = last * shares * 1e9 if shares else None
        eps, dps, rev = p.get("eps_ttm"), p.get("dps"), p.get("revenue_ttm_bn")
        out = {
            "market_cap": _num(mcap, 0),
            "pe_ttm": _num(last / eps, 2) if eps and eps > 0 else None,
            "eps_ttm": eps,
            "dividend_yield": _num(dps / last, 5) if dps is not None else None,
            "dps": dps,
            "ps_ttm": _num(mcap / (rev * 1e9), 2) if mcap and rev else None,
            "revenue_ttm": _num(rev * 1e9, 0) if rev else None,
            "revenue_growth": p.get("revenue_growth"),
            "net_margin": p.get("net_margin"),
        }
    elif inst.asset_class == "crypto":
        supply = p.get("circulating_supply_m")
        out = {"market_cap": _num(last * supply * 1e6, 0) if supply else None,
               "circulating_supply": supply * 1e6 if supply else None,
               "max_supply": p["max_supply_m"] * 1e6 if p.get("max_supply_m") else None}
    elif inst.asset_class == "etf":
        out = {"expense_ratio": p.get("expense_ratio"), "aum": p.get("aum_bn", 0) * 1e9 or None}
    return out


def summary(inst: m.Instrument, s: Series | None, spark_points: int = 0) -> dict:
    row: dict = {
        "id": inst.id,
        "symbol": inst.symbol,
        "name": inst.name,
        "asset_class": inst.asset_class,
        "quote_type": inst.quote_type,
        "currency": inst.currency,
        "region": inst.region,
        "country": inst.country,
        "sector": inst.sector,
        "exchange": inst.exchange,
        "tags": inst.tags or [],
        "source_id": inst.source_id,
    }
    if s is None or len(s.close) == 0:
        row.update({"last": None, "as_of": None, "change_1d": None, "perf": {}, "vol_1y": None,
                    "data_status": "missing"})
        return row
    closes = s.close
    last = float(closes[-1])
    prev = float(closes[-2]) if len(closes) > 1 else None
    row.update({
        "last": _num(last),
        "prev_close": _num(prev),
        "as_of": s.last_date.isoformat(),
        "change_1d_abs": _num(last - prev) if prev is not None else None,
        "perf": an.performance(s.dates, closes, inst.quote_type),
        "vol_1y": _num(an.volatility(closes, inst.quote_type, inst.calendar,
                                     window=an.periods_per_year(inst.calendar))),
        "data_status": "ok",
    })
    f = fundamentals(inst, last)
    for k in ("market_cap", "pe_ttm", "dividend_yield"):
        row[k] = f.get(k)
    if spark_points:
        row["spark"] = [_num(v) for v in closes[-spark_points:]]
    return row


def list_instruments(session: Session, q: str | None = None, asset_class: str | None = None,
                     region: str | None = None, sort: str = "default", order: str = "desc",
                     spark_points: int = 30) -> list[dict]:
    stmt = select(m.Instrument)
    if asset_class:
        stmt = stmt.where(m.Instrument.asset_class.in_(asset_class.split(",")))
    if region:
        stmt = stmt.where(m.Instrument.region.in_(region.split(",")))
    insts = list(session.scalars(stmt))
    if q:
        ql = q.lower().strip()
        insts = [i for i in insts if ql in i.id.lower() or ql in i.name.lower() or ql in (i.symbol or "").lower()
                 or ql in (i.sector or "").lower()]
    series = cache.get_all(session)
    rows = [summary(i, series.get(i.id), spark_points) for i in insts]
    if sort == "default":
        rows.sort(key=lambda r: (ASSET_CLASS_ORDER.index(r["asset_class"]), r["name"]))
        return rows

    def key(r: dict):
        if sort.startswith("perf."):
            v = r["perf"].get(sort.split(".", 1)[1])
        else:
            v = r.get(sort)
        if isinstance(v, str):
            return (0, v.lower())
        return (0, v) if v is not None else (1, 0)

    present = [r for r in rows if key(r)[0] == 0]
    missing = [r for r in rows if key(r)[0] == 1]
    if sort.startswith("perf.") or sort in ("vol_1y", "last"):
        # Yields move in basis points and prices in %, so their numbers are not comparable: rank prices
        # among prices, then yields among yields, never interleaved.
        prices = sorted((r for r in present if r["quote_type"] == "price"), key=key, reverse=(order == "desc"))
        yields = sorted((r for r in present if r["quote_type"] != "price"), key=key, reverse=(order == "desc"))
        return prices + yields + missing
    present.sort(key=key, reverse=(order == "desc"))
    return present + missing  # missing values always last, regardless of direction


def _benchmark_for(inst: m.Instrument) -> str | None:
    p = inst.profile or {}
    if inst.asset_class == "equity":
        return p.get("benchmark")
    if inst.asset_class in ("etf", "crypto"):
        return "SPX"
    return None


def related(session: Session, inst: m.Instrument) -> list[str]:
    p = inst.profile or {}
    ids: list[str] = []
    ids += p.get("members", [])
    if p.get("tracks") and isinstance(p["tracks"], str):
        ids.append(p["tracks"])
    if p.get("rate_driver"):
        ids.append(p["rate_driver"])
    if p.get("cross_of"):
        ids += p["cross_of"]
    if p.get("benchmark"):
        ids.append(p["benchmark"])
    peers = session.scalars(select(m.Instrument.id).where(
        m.Instrument.asset_class == inst.asset_class, m.Instrument.id != inst.id,
        (m.Instrument.sector == inst.sector) if inst.sector else (m.Instrument.region == inst.region),
    ))
    ids += list(peers)
    # indices that list this instrument as a member
    for idx in session.scalars(select(m.Instrument).where(m.Instrument.asset_class == "index")):
        if inst.id in (idx.profile or {}).get("members", []):
            ids.append(idx.id)
    seen: list[str] = []
    for i in ids:
        if i != inst.id and i not in seen and session.get(m.Instrument, i) is not None:
            seen.append(i)
    return seen[:8]


def macro_context(session: Session, inst: m.Instrument, news_rows: list, events: list, limit: int = 5) -> list[dict]:
    """Indicators relevant to an instrument, each with the reason it is shown.

    ``linked`` indicators are referenced by an intelligence item or calendar event that mentions the
    instrument; ``region`` indicators merely share its region. Neither claims causation.
    """
    from app.services import macro  # local import: macro imports this module

    linked: list[str] = []
    for n in news_rows:
        linked += list(n.related_indicators or [])
    linked += [e.indicator_id for e in events if e.indicator_id]
    ordered = list(dict.fromkeys(linked))
    regional = [i.id for i in session.scalars(select(m.Indicator).where(m.Indicator.region == inst.region,
                                                                        m.Indicator.category != "housing_finance")
                                              .order_by(m.Indicator.category, m.Indicator.name))]
    srcs = sources(session)
    out = []
    for iid, reason in [(i, "linked") for i in ordered] + [(i, "region") for i in regional if i not in ordered]:
        ind = session.get(m.Indicator, iid)
        if ind is None or any(o["id"] == iid for o in out):
            continue
        row = macro.indicator_summary(session, ind, srcs)
        out.append({"id": ind.id, "name": ind.name, "region": ind.region, "unit": ind.unit,
                    "frequency": ind.frequency, "latest": row["latest"], "change": row["change"], "reason": reason})
        if len(out) >= limit:
            break
    return out


def detail(session: Session, instrument_id: str) -> dict | None:
    inst = session.get(m.Instrument, instrument_id.upper())
    if inst is None:
        return None
    series = cache.get_all(session)
    s = series.get(inst.id)
    base = summary(inst, s)
    srcs = sources(session)
    base["description"] = inst.description
    base["calendar"] = inst.calendar
    base["profile"] = inst.profile or {}
    base["fundamentals"] = fundamentals(inst, base.get("last"))
    base["provenance"] = provenance(srcs.get(s.source_id if s else inst.source_id), s.last_date if s else None)
    from app.services.coverage import real_source_status  # local import: coverage imports providers
    base["provenance"]["real_source"] = real_source_status(session, "instrument", inst.id,
                                                           s.source_id if s else inst.source_id)
    base["related"] = [summary(session.get(m.Instrument, r), series.get(r), 30) for r in related(session, inst)]

    stats: dict = {}
    if s is not None and len(s.close) > 2:
        c, qt, cal = s.close, inst.quote_type, inst.calendar
        ppy = an.periods_per_year(cal)
        window = c[-ppy:]
        stats["high_52w"] = _num(float(np.nanmax(window)))
        stats["low_52w"] = _num(float(np.nanmin(window)))
        stats["vol_3m"] = _num(an.volatility(c, qt, cal, window=ppy // 4))
        stats["vol_1y"] = _num(an.volatility(c, qt, cal, window=ppy))
        stats["zscore_1d"] = _num(an.zscore_last(c, qt), 2)
        stats["observations"] = len(c)
        stats["first_date"] = s.dates[0].isoformat()
        if qt == "price":
            dd1, _, _ = an.max_drawdown(window)
            dda, pk, tr = an.max_drawdown(c)
            stats["max_drawdown_1y"] = _num(dd1)
            stats["max_drawdown_all"] = _num(dda)
            stats["max_drawdown_all_dates"] = (
                [s.dates[pk].isoformat(), s.dates[tr].isoformat()] if pk is not None else None)
            stats["from_52w_high"] = _num(c[-1] / np.nanmax(window) - 1)
        vol = s.volume[-21:]
        if np.isfinite(vol).any():
            stats["avg_volume_1m"] = _num(float(np.nanmean(vol)), 0)
        bench_id = _benchmark_for(inst)
        bench = series.get(bench_id) if bench_id else None
        bench_src = session.get(m.DataSource, bench.source_id) if bench is not None else None
        own_src = session.get(m.DataSource, s.source_id)
        mixed = bench_src is not None and own_src is not None and bench_src.is_demo != own_src.is_demo
        if mixed:
            # a beta between a real and a simulated series measures nothing real: withhold it
            stats["beta_withheld"] = f"{bench_id} is {'simulated' if bench_src.is_demo else 'real'} data; " \
                                     f"this series is {'simulated' if own_src.is_demo else 'real'}"
        if bench is not None and qt == "price" and not mixed:
            cal_dates, aligned, _ = an.align(
                {"a": (s.dates, c, cal), "b": (bench.dates, bench.close, "weekdays")},
                s.dates[max(0, len(s.dates) - ppy)], s.dates[-1])
            ra = np.diff(np.log(aligned["a"]))
            rb = np.diff(np.log(aligned["b"]))
            stats["beta_1y"] = _num(an.beta(ra, rb), 2)
            stats["beta_benchmark"] = bench_id
    base["stats"] = stats

    news_rows = [n for n in session.scalars(select(m.NewsItem).order_by(m.NewsItem.published_at.desc()))
                 if inst.id in (n.related_instruments or [])]
    base["news"] = [{"id": n.id, "headline": n.headline, "published_at": _iso_or_none(n.published_at),
                     "category": n.category, "source_label": n.source_label} for n in news_rows[:6]]
    events = [e for e in session.scalars(select(m.EconomicEvent).order_by(m.EconomicEvent.scheduled_at))
              if inst.id in (e.related_instruments or [])]
    as_of = market_as_of(session)
    base["events"] = [{"id": e.id, "title": e.title, "scheduled_at": e.scheduled_at.isoformat(),
                       "kind": e.kind, "importance": e.importance, "region": e.region}
                      for e in events if as_of is None or e.scheduled_at.date() > as_of][:5]
    base["macro_context"] = macro_context(session, inst, news_rows, events)
    notes = session.scalars(select(m.ResearchNote).where(m.ResearchNote.instrument_id == inst.id))
    base["notes"] = [{"id": n.id, "title": n.title, "body": n.body, "updated_at": n.updated_at.isoformat()
                      if n.updated_at else None} for n in notes]
    return base


SMA_PERIODS = (20, 50, 200)


def history(session: Session, instrument_id: str, range_key: str = "1Y", interval: str = "D",
            sma: tuple[int, ...] = ()) -> dict | None:
    inst = session.get(m.Instrument, instrument_id.upper())
    if inst is None:
        return None
    s = cache.get(session, inst.id)
    if s is None or not s.dates:
        return {"id": inst.id, "range": range_key, "interval": interval, "quote_type": inst.quote_type, "bars": [],
                "change": None, "data_status": "missing", "available_ranges": [], "overlays": {}}
    dates, o, h, low, c, v = an.resample(s.dates, s.open, s.high, s.low, s.close, s.volume, interval)
    start = an.range_start(range_key, dates[-1], dates[0])
    i0 = an.index_at_or_before(dates, start) or 0
    bars = [{"t": dates[i].isoformat(), "o": _num(o[i]), "h": _num(h[i]), "l": _num(low[i]), "c": _num(c[i]),
             "v": _num(v[i], 0)} for i in range(i0, len(dates))]
    # moving averages are computed on the full history, then cut to the window, so the first visible
    # value already reflects the preceding periods
    overlays = {}
    for n in sma:
        vals = an.sma(np.asarray(c, dtype=float), n)[i0:]
        overlays[f"sma{n}"] = [None if not np.isfinite(x) else round(float(x), 6) for x in vals]
    window = np.asarray(c[i0:], dtype=float)
    return {
        "id": inst.id,
        "range": range_key,
        "interval": interval,
        "quote_type": inst.quote_type,
        "currency": inst.currency,
        "bars": bars,
        "overlays": overlays,
        "change": an.change(np.asarray(c, dtype=float), i0, len(c) - 1, inst.quote_type),
        "high": _num(float(np.nanmax(window))),
        "low": _num(float(np.nanmin(window))),
        "truncated": (s.dates[0] - start).days > an.HISTORY_SLACK_DAYS,
        "first_date": s.dates[0].isoformat(),
        "available_ranges": an.available_ranges(s.dates[0], s.dates[-1]),
        "has_ohlc": bool(np.isfinite(s.open).any()),
        "has_volume": bool(np.isfinite(s.volume).any()),
        "data_status": "ok",
    }
