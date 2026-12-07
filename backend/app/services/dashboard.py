"""Market overview composition."""

from __future__ import annotations

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services import analytics as an
from app.services import intelligence, macro
from app.services.market import _num, market_as_of, market_freshness, summary
from app.services.series import cache

SNAPSHOT = {
    "indices": ["SPX", "NDX", "SX5E", "DAX", "UKX", "N225", "PX"],
    "stocks": ["NVDA", "AAPL", "MSFT", "ASML", "TSLA", "CEZ"],
    "crypto": ["BTC", "ETH", "SOL"],
    "commodities": ["XAU", "BRENT", "NG", "HG"],
    "fx": ["EURUSD", "EURCZK", "USDJPY"],
    "rates": ["US10Y", "US2Y", "DE10Y", "CZ10Y"],
}
CROSS_ASSET = ["SPX", "NDX", "SX5E", "PX", "N225", "VWCE", "EEM", "TLT", "BTC", "ETH", "XAU", "BRENT", "HG",
               "EURUSD", "EURCZK", "US10Y", "CZ10Y"]
KEY_INDICATORS = ["FED_FUNDS", "ECB_DFR", "CNB_REPO", "US_CPI", "EA_HICP", "CZ_HICP", "US_UNRATE", "CZ_GDP"]
FALLBACK_INDICATORS = {"CZ_HICP": "CZ_CPI"}  # without the Eurostat feed, show the (simulated) national CPI


def _mention_counts(session: Session) -> dict[str, int]:
    counts: dict[str, int] = {}
    for n in session.scalars(select(m.NewsItem)):
        for iid in n.related_instruments or []:
            counts[iid] = counts.get(iid, 0) + 1
    return counts


def anomalies(session: Session, lookback_sessions: int = 5, limit: int = 8) -> list[dict]:
    series = cache.get_all(session)
    out: list[dict] = []
    for inst in session.scalars(select(m.Instrument)):
        s = series.get(inst.id)
        if s is None or len(s.close) < 300:
            continue
        c, qt = s.close, inst.quote_type
        n = len(c)
        ppy = an.periods_per_year(inst.calendar)
        for i in range(n - lookback_sessions, n):
            z = an.zscore_last(c, qt, at=i)
            if z is not None and abs(z) >= 3.0:
                chg = an.change(c, i - 1, i, qt)
                out.append({"type": "unusual_move", "instrument_id": inst.id, "name": inst.name,
                            "date": s.dates[i].isoformat(), "zscore": round(z, 2), "change": chg,
                            "quote_type": qt, "severity": abs(z),
                            "text": f"{'Up' if z > 0 else 'Down'} move of {abs(z):.1f}σ vs. the prior 60 sessions"})
        window = c[-ppy:]
        recent = c[-lookback_sessions:]
        if np.nanmax(recent) >= np.nanmax(window):
            i = n - lookback_sessions + int(np.nanargmax(recent))
            out.append({"type": "high_52w", "instrument_id": inst.id, "name": inst.name, "quote_type": qt,
                        "date": s.dates[i].isoformat(), "value": _num(c[i]), "severity": 2.5,
                        "text": "New 52-week high" + (" (yield)" if qt == "yield" else "")})
        elif np.nanmin(recent) <= np.nanmin(window):
            i = n - lookback_sessions + int(np.nanargmin(recent))
            out.append({"type": "low_52w", "instrument_id": inst.id, "name": inst.name, "quote_type": qt,
                        "date": s.dates[i].isoformat(), "value": _num(c[i]), "severity": 2.5,
                        "text": "New 52-week low" + (" (yield)" if qt == "yield" else "")})
        v1m = an.volatility(c, qt, inst.calendar, window=21)
        v1y = an.volatility(c, qt, inst.calendar, window=ppy)
        if v1m and v1y and v1m / v1y >= 1.6:
            out.append({"type": "vol_spike", "instrument_id": inst.id, "name": inst.name, "quote_type": qt,
                        "date": s.dates[-1].isoformat(), "ratio": round(v1m / v1y, 2), "severity": 2.0 + v1m / v1y / 2,
                        "text": f"1-month volatility {v1m / v1y:.1f}x its 1-year average"})
    out.sort(key=lambda a: (-a["severity"], a["date"]), reverse=False)
    # keep one entry per instrument+type, newest first within severity ordering
    seen: set[tuple[str, str]] = set()
    unique = []
    for a in out:
        key = (a["instrument_id"], a["type"])
        if key not in seen:
            seen.add(key)
            unique.append(a)
    mentions = _mention_counts(session)
    for a in unique:
        # a pointer to related coverage only; never an explanation of the move
        a["news_count"] = mentions.get(a["instrument_id"], 0)
    return unique[:limit]


def dashboard(session: Session) -> dict:
    series = cache.get_all(session)
    insts = {i.id: i for i in session.scalars(select(m.Instrument))}

    def summ(iid: str, spark: int = 0) -> dict | None:
        inst = insts.get(iid)
        return summary(inst, series.get(iid), spark) if inst else None

    snapshot = {g: [x for x in (summ(i, 60) for i in ids) if x] for g, ids in SNAPSHOT.items()}
    cross = [x for x in (summ(i) for i in CROSS_ASSET) if x]
    all_rows = [summary(i, series.get(i.id)) for i in insts.values()]
    up = sum(1 for r in all_rows if r["perf"].get("1D") is not None and r["perf"]["1D"] > 0)
    down = sum(1 for r in all_rows if r["perf"].get("1D") is not None and r["perf"]["1D"] < 0)
    as_of = market_as_of(session)
    cal = macro.calendar(session, start=as_of, end=None, min_importance=2) if as_of else {"events": []}
    upcoming = [e for e in cal["events"] if e["status"] == "upcoming"][:8]
    ind_rows = {i["id"]: i for i in macro.list_indicators(session)}
    fresh = market_freshness(session)
    return {
        "as_of": fresh["as_of"].isoformat() if fresh["as_of"] else None,
        "as_of_age_days": fresh["age_days"],
        "as_of_stale": fresh["stale"],
        "snapshot": snapshot,
        "cross_asset": cross,
        "breadth": {"up": up, "down": down, "total": len(all_rows)},
        "indicators": [ind_rows[i] for i in (k if k in ind_rows else FALLBACK_INDICATORS.get(k, k)
                                             for k in KEY_INDICATORS) if i in ind_rows],
        "news": intelligence.list_items(session, limit=5),
        "events": upcoming,
        "anomalies": anomalies(session),
    }
