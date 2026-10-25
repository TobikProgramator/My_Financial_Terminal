"""Market-intelligence items with facts resolved against stored data.

A news item stores *fact specifications* such as ``{"kind": "return", "instrument": "NVDA", ...}``.
This module computes each one from the database at read time, so a fact can never disagree with the
chart it refers to. A fact that cannot be computed is returned as ``unavailable`` rather than
silently dropped or guessed.
"""

from __future__ import annotations

from datetime import date

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services import analytics as an
from app.services import realestate
from app.services.market import fundamentals, market_as_of, provenance, sources
from app.services.series import cache


def _iso_or_none(d) -> str | None:
    return d.isoformat() if d else None

def _fmt_pct(x: float, signed: bool = True) -> str:
    return f"{x * 100:+.1f}%" if signed else f"{x * 100:.1f}%"


def _fmt_date(d: date) -> str:
    return f"{d.day} {d.strftime('%b %Y')}"  # portable (no %-d on Windows)


def _fmt_level(v: float) -> str:
    return f"{v:,.2f}" if abs(v) < 1000 else f"{v:,.0f}"


def _fmt_val(v: float | None, unit: str | None) -> str:
    if v is None:
        return "n/a"
    if unit and unit.startswith("%"):
        return f"{v:.2f}%"
    if unit == "k jobs":
        return f"{v:,.0f}k"
    return f"{v:g}"


def _unavailable(spec: dict, why: str) -> dict:
    return {"kind": spec.get("kind"), "status": "unavailable", "text": f"Data unavailable: {why}", "spec": spec}


def resolve_fact(session: Session, spec: dict) -> dict:
    kind = spec.get("kind")
    series = cache.get_all(session)
    try:
        if kind in ("return", "change_bp"):
            inst = session.get(m.Instrument, spec["instrument"])
            s = series.get(spec["instrument"])
            if inst is None or s is None:
                return _unavailable(spec, f"no series for {spec['instrument']}")
            d0, d1 = date.fromisoformat(spec["start"]), date.fromisoformat(spec["end"])
            i0, i1 = an.index_at_or_before(s.dates, d0), an.index_at_or_before(s.dates, d1)
            if i0 is None or i1 is None or i0 == i1:
                return _unavailable(spec, "dates outside stored history")
            v = an.change(s.close, i0, i1, inst.quote_type)
            if v is None:
                return _unavailable(spec, "missing values")
            if inst.quote_type == "yield":
                text = (f"{inst.name} moved {v:+.1f} bp, from {s.close[i0]:.3f}% ({_fmt_date(s.dates[i0])}) "
                        f"to {s.close[i1]:.3f}% ({_fmt_date(s.dates[i1])}).")
                unit = "bp"
            else:
                one_day = (i1 - i0) == 1
                period = f"on {_fmt_date(s.dates[i1])}" if one_day else \
                    f"between {_fmt_date(s.dates[i0])} and {_fmt_date(s.dates[i1])}"
                text = f"{inst.name} {'rose' if v >= 0 else 'fell'} {_fmt_pct(abs(v), False)} {period} " \
                       f"(close {_fmt_level(s.close[i1])} {inst.currency})."
                unit = "pct"
            return {"kind": kind, "status": "ok", "text": text, "value": v, "unit": unit,
                    "instrument_id": inst.id, "source_id": s.source_id}

        if kind == "high_52w":
            inst = session.get(m.Instrument, spec["instrument"])
            s = series.get(spec["instrument"])
            if inst is None or s is None:
                return _unavailable(spec, "no series")
            i = an.index_at_or_before(s.dates, date.fromisoformat(spec["date"]))
            if i is None:
                return _unavailable(spec, "date outside history")
            lookback = an.periods_per_year(inst.calendar)
            window = s.close[max(0, i - lookback): i + 1]
            is_high = bool(s.close[i] >= np.nanmax(window))
            rank_text = "the highest close of the trailing 52 weeks" if is_high else \
                f"{(s.close[i] / np.nanmax(window) - 1) * 100:.1f}% below its trailing 52-week high"
            return {"kind": kind, "status": "ok", "value": float(s.close[i]), "unit": "level",
                    "instrument_id": inst.id, "source_id": s.source_id, "is_high": is_high,
                    "text": f"{inst.name} closed at {_fmt_level(s.close[i])} on {_fmt_date(s.dates[i])}, "
                            f"{rank_text}."}

        if kind == "vol_rank":
            inst = session.get(m.Instrument, spec["instrument"])
            s = series.get(spec["instrument"])
            if inst is None or s is None:
                return _unavailable(spec, "no series")
            i = an.index_at_or_before(s.dates, date.fromisoformat(spec["date"]))
            z = an.zscore_last(s.close, inst.quote_type, at=i) if i else None
            if z is None:
                return _unavailable(spec, "insufficient history for a z-score")
            return {"kind": kind, "status": "ok", "value": z, "unit": "z", "instrument_id": inst.id,
                    "source_id": s.source_id,
                    "text": f"The {_fmt_date(s.dates[i])} move in {inst.name} was {abs(z):.1f} standard deviations "
                            f"{'above' if z > 0 else 'below'} zero, versus its previous 60 sessions."}

        if kind == "indicator":
            ind = session.get(m.Indicator, spec["indicator"])
            q = select(m.IndicatorObservation).where(m.IndicatorObservation.indicator_id == spec["indicator"])
            obs = list(session.scalars(q.order_by(m.IndicatorObservation.period)))
            if ind is None or not obs:
                return _unavailable(spec, f"no observations for {spec['indicator']}")
            if spec.get("period"):
                p = date.fromisoformat(spec["period"])
                idx = next((k for k, o in enumerate(obs) if o.period == p), None)
                if idx is None:
                    return _unavailable(spec, "period not found")
            else:
                idx = len(obs) - 1
            o = obs[idx]
            prev = obs[idx - 1].value if idx > 0 else None
            label = o.period.strftime("%b %Y") if ind.frequency in ("M", "Q") else f"since {_fmt_date(o.period)}"
            if ind.frequency == "Q":
                label = f"Q{(o.period.month - 1) // 3 + 1} {o.period.year}"
            prev_text = f" (previous {_fmt_val(prev, ind.unit)})" if prev is not None else ""
            return {"kind": kind, "status": "ok", "value": o.value, "unit": ind.unit, "indicator_id": ind.id,
                    "source_id": o.source_id,
                    "text": f"{ind.name}: {_fmt_val(o.value, ind.unit)} ({label}){prev_text}."}

        if kind == "event":
            e = session.get(m.EconomicEvent, spec["event"])
            if e is None:
                return _unavailable(spec, "event not found")
            if e.actual is None:
                return {"kind": kind, "status": "ok", "event_id": e.id, "source_id": e.source_id,
                        "text": f"{e.title} is scheduled for {_fmt_date(e.scheduled_at.date())}; consensus "
                                f"{_fmt_val(e.consensus, e.unit)}, previous {_fmt_val(e.previous, e.unit)}."}
            surprise = e.actual - e.consensus if e.consensus is not None else None
            stext = "" if surprise is None else (
                " - in line with consensus" if abs(surprise) < 1e-9 else
                f" - {'above' if surprise > 0 else 'below'} the {_fmt_val(e.consensus, e.unit)} consensus")
            return {"kind": kind, "status": "ok", "event_id": e.id, "value": e.actual, "source_id": e.source_id,
                    "text": f"{e.title}: actual {_fmt_val(e.actual, e.unit)}{stext} "
                            f"(previous {_fmt_val(e.previous, e.unit)})."}

        if kind == "valuation":
            inst = session.get(m.Instrument, spec["instrument"])
            s = series.get(spec["instrument"])
            if inst is None or s is None:
                return _unavailable(spec, "no series")
            f = fundamentals(inst, float(s.close[-1]))
            if not f.get("pe_ttm"):
                return _unavailable(spec, "no earnings data")
            dy = f.get("dividend_yield")
            return {"kind": kind, "status": "ok", "instrument_id": inst.id, "source_id": s.source_id,
                    "value": f["pe_ttm"], "unit": "x",
                    "text": f"At {_fmt_level(s.close[-1])} {inst.currency} ({_fmt_date(s.dates[-1])}), {inst.name} "
                            f"trades on {f['pe_ttm']:.1f}x trailing earnings"
                            + (f" with a {dy * 100:.1f}% dividend yield." if dy else ".")}

        if kind == "re_metric":
            v, period = realestate.metric(session, spec["region"], spec["metric"])
            reg = session.get(m.RealEstateRegion, spec["region"])
            if v is None or reg is None:
                return _unavailable(spec, "real-estate metric not available")
            labels = {"price_to_income": ("price of a 70 m2 flat in years of average gross wage", "years"),
                      "flat_index_change_1y": ("1-year change in flat prices", "pct"),
                      "flat_price_change_1y": ("1-year change in average flat price per m2", "pct")}
            label, unit = labels.get(spec["metric"], (spec["metric"], "pct"))
            q = date.fromisoformat(period)
            when = f"Q{(q.month - 1) // 3 + 1} {q.year}" if spec["metric"].startswith("flat_index") else str(q.year)
            shown = f"{v:.1f}" if unit == "years" else _fmt_pct(v, True)
            return {"kind": kind, "status": "ok", "value": v, "unit": unit, "region_id": reg.id,
                    "source_id": reg.source_id, "text": f"{reg.name}: {label} {shown} ({when})."}
    except (KeyError, ValueError) as exc:
        return _unavailable(spec, f"invalid fact specification ({exc})")
    return _unavailable(spec, f"unknown fact kind {kind!r}")


def _real_source_of(session: Session, spec: dict) -> m.DataSource | None:
    """The non-demo source now behind a fact's instrument or indicator, if any."""
    src_id = None
    if spec.get("instrument"):
        s = cache.get_all(session).get(spec["instrument"])
        src_id = s.source_id if s else None
    elif spec.get("indicator"):
        o = session.scalars(select(m.IndicatorObservation)
                            .where(m.IndicatorObservation.indicator_id == spec["indicator"]).limit(1)).first()
        src_id = o.source_id if o else None
    src = session.get(m.DataSource, src_id) if src_id else None
    return src if src is not None and not src.is_demo else None


def resolve_item_fact(session: Session, spec: dict, item_is_demo: bool) -> dict:
    """Resolve a fact for a news item. A *simulated* item must not borrow numbers from a *real* series:
    the headline was written about simulated data, so pairing it with real values would mislead."""
    if item_is_demo:
        real = _real_source_of(session, spec)
        if real is not None:
            return _unavailable(spec, f"this is a simulated item and the data it refers to now comes from "
                                      f"{real.name}; see the instrument or indicator for real values")
    return resolve_fact(session, spec)


def _item(session: Session, n: m.NewsItem, srcs: dict, full: bool) -> dict:
    out = {
        "id": n.id, "headline": n.headline, "summary": n.summary, "published_at": _iso_or_none(n.published_at),
        "category": n.category, "source_label": n.source_label, "url": n.url,
        "related_instruments": n.related_instruments or [], "related_indicators": n.related_indicators or [],
        "related_events": n.related_events or [],
        "provenance": provenance(srcs.get(n.source_id), n.published_at.date() if n.published_at else None),
    }
    if full:
        src = srcs.get(n.source_id)
        out["facts"] = [resolve_item_fact(session, f, src is None or src.is_demo) for f in (n.facts or [])]
        out["interpretations"] = n.interpretations or []
        out["analysis"] = {"text": n.analysis, "method": n.analysis_method} if n.analysis else None
        out["events"] = [
            {"id": e.id, "title": e.title, "scheduled_at": e.scheduled_at.isoformat(), "kind": e.kind,
             "actual": e.actual, "consensus": e.consensus, "previous": e.previous, "unit": e.unit}
            for e in (session.get(m.EconomicEvent, eid) for eid in (n.related_events or [])) if e is not None
        ]
        out["indicators"] = [
            {"id": i.id, "name": i.name, "unit": i.unit}
            for i in (session.get(m.Indicator, iid) for iid in (n.related_indicators or [])) if i is not None
        ]
    return out


def list_items(session: Session, category: str | None = None, instrument: str | None = None,
               full: bool = False, limit: int = 50) -> list[dict]:
    stmt = select(m.NewsItem).order_by(m.NewsItem.published_at.desc())
    if category:
        stmt = stmt.where(m.NewsItem.category == category)
    srcs = sources(session)
    rows = [n for n in session.scalars(stmt) if not instrument or instrument.upper() in (n.related_instruments or [])]
    return [_item(session, n, srcs, full) for n in rows[:limit]]


def get_item(session: Session, item_id: str) -> dict | None:
    n = session.get(m.NewsItem, item_id)
    return _item(session, n, sources(session), True) if n else None


def as_of(session: Session) -> date | None:
    return market_as_of(session)
