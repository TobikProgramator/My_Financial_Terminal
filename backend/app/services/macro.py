"""Economic indicators and the economic calendar."""

from __future__ import annotations

from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services.market import market_as_of, provenance, sources


def _iso_or_none(d) -> str | None:
    return d.isoformat() if d else None

def _obs(session: Session, indicator_id: str) -> list[m.IndicatorObservation]:
    return list(session.scalars(select(m.IndicatorObservation)
                                .where(m.IndicatorObservation.indicator_id == indicator_id)
                                .order_by(m.IndicatorObservation.period)))


def indicator_summary(session: Session, ind: m.Indicator, srcs: dict, history: bool = False) -> dict:
    obs = _obs(session, ind.id)
    last = obs[-1] if obs else None
    prev = obs[-2] if len(obs) > 1 else None
    year_ago = None
    if last:
        target = date(last.period.year - 1, last.period.month, 1)
        cands = [o for o in obs if o.period <= target]
        year_ago = cands[-1] if cands else None
    out = {
        "id": ind.id, "name": ind.name, "region": ind.region, "category": ind.category, "unit": ind.unit,
        "frequency": ind.frequency, "description": ind.description,
        "latest": {"period": last.period.isoformat(), "value": last.value,
                   "released_at": last.released_at.isoformat() if last.released_at else None} if last else None,
        "previous": {"period": prev.period.isoformat(), "value": prev.value} if prev else None,
        "change": round(last.value - prev.value, 3) if last and prev else None,
        "year_ago": {"period": year_ago.period.isoformat(), "value": year_ago.value} if year_ago else None,
        "spark": [o.value for o in obs[-24:]] if ind.frequency != "D" else None,
        "provenance": provenance(srcs.get(last.source_id if last else ind.source_id),
                                 (last.released_at or last.period) if last else None, frequency=ind.frequency),
    }
    from app.services.coverage import real_source_status  # local import: coverage imports providers
    out["provenance"]["real_source"] = real_source_status(session, "indicator", ind.id,
                                                          last.source_id if last else ind.source_id)
    if history:
        out["history"] = [{"period": o.period.isoformat(), "value": o.value,
                           "released_at": o.released_at.isoformat() if o.released_at else None} for o in obs]
        events = session.scalars(select(m.EconomicEvent).where(m.EconomicEvent.indicator_id == ind.id)
                                 .order_by(m.EconomicEvent.scheduled_at))
        events = list(events)
        out["events"] = [event_dict(e, market_as_of(session)) for e in events]
        items = [n for n in session.scalars(select(m.NewsItem).order_by(m.NewsItem.published_at.desc()))
                 if ind.id in (n.related_indicators or [])]
        out["news"] = [{"id": n.id, "headline": n.headline, "published_at": _iso_or_none(n.published_at),
                        "category": n.category} for n in items[:5]]
        # instruments that intelligence items or calendar events tie to this indicator, most-cited first
        counts: dict[str, int] = {}
        for ref in [n.related_instruments for n in items] + [e.related_instruments for e in events]:
            for iid in ref or []:
                counts[iid] = counts.get(iid, 0) + 1
        known = {i.id: i for i in session.scalars(select(m.Instrument).where(m.Instrument.id.in_(list(counts))))}
        ranked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
        out["related_instruments"] = [
            {"id": i, "name": known[i].name, "mentions": c} for i, c in ranked if i in known][:8]
    return out


def list_indicators(session: Session, region: str | None = None, category: str | None = None) -> list[dict]:
    stmt = select(m.Indicator)
    if region:
        stmt = stmt.where(m.Indicator.region.in_(region.split(",")))
    if category:
        stmt = stmt.where(m.Indicator.category.in_(category.split(",")))
    else:  # housing-finance series have their own view (Real estate > Housing finance)
        stmt = stmt.where(m.Indicator.category != "housing_finance")
    srcs = sources(session)
    order = {"policy": 0, "inflation": 1, "growth": 2, "labour": 3, "housing": 4}
    rows = sorted(session.scalars(stmt), key=lambda i: (order.get(i.category, 9), i.region, i.name))
    return [indicator_summary(session, i, srcs) for i in rows]


def get_indicator(session: Session, indicator_id: str) -> dict | None:
    ind = session.get(m.Indicator, indicator_id.upper())
    return indicator_summary(session, ind, sources(session), history=True) if ind else None


def _superseded(e: m.EconomicEvent) -> bool:
    """A simulated event whose indicator now comes from a real source: its simulated previous/actual
    values would contradict the real series, so they are withheld rather than shown side by side."""
    if e.indicator_id is None:
        return False
    from sqlalchemy.orm import object_session

    session = object_session(e)
    ev_src = session.get(m.DataSource, e.source_id) if session else None
    if ev_src is None or not ev_src.is_demo:
        return False
    obs = session.scalars(select(m.IndicatorObservation).where(
        m.IndicatorObservation.indicator_id == e.indicator_id).limit(1)).first()
    ind_src = session.get(m.DataSource, obs.source_id) if obs else None
    return ind_src is not None and not ind_src.is_demo


def market_reaction(e: m.EconomicEvent) -> list[dict]:
    """Close-to-close change of each related instrument on the release day, from stored data.

    It is shown as "move on the day", never as the effect of the release. It is only computed when the
    event and the instrument series are both simulated or both real, so a simulated release is never
    paired with a real market move (or the reverse).
    """
    from sqlalchemy.orm import object_session

    from app.services import analytics as an
    from app.services.series import cache

    session = object_session(e)
    if session is None or not e.related_instruments:
        return []
    ev_src = session.get(m.DataSource, e.source_id)
    series = cache.get_all(session)
    day = e.scheduled_at.date()
    out = []
    for iid in e.related_instruments:
        s = series.get(iid)
        inst = session.get(m.Instrument, iid)
        if s is None or inst is None:
            continue
        s_src = session.get(m.DataSource, s.source_id)
        if ev_src is None or s_src is None or ev_src.is_demo != s_src.is_demo:
            continue
        i1 = an.index_at_or_before(s.dates, day)
        if i1 is None or i1 == 0 or s.dates[i1] != day:  # no observation on the release day
            continue
        chg = an.change(s.close, i1 - 1, i1, inst.quote_type)
        if chg is not None:
            out.append({"id": iid, "change": chg, "quote_type": inst.quote_type, "date": day.isoformat(),
                        "source_id": s.source_id})
    return out


def event_dict(e: m.EconomicEvent, as_of: date | None) -> dict:
    released = e.actual is not None or (as_of is not None and e.scheduled_at.date() <= as_of)
    superseded = _superseded(e)
    previous, consensus, actual = (None, None, None) if superseded else (e.previous, e.consensus, e.actual)
    surprise = None
    if actual is not None and consensus is not None:
        surprise = round(actual - consensus, 3)
    return {
        "id": e.id, "scheduled_at": e.scheduled_at.isoformat(), "region": e.region, "title": e.title,
        "kind": e.kind, "importance": e.importance, "indicator_id": e.indicator_id, "unit": e.unit,
        "previous": previous, "consensus": consensus, "actual": actual, "surprise": surprise,
        "values_withheld": superseded,
        "market_reaction": market_reaction(e) if released else [],
        "status": "released" if released else "upcoming",
        "related_instruments": e.related_instruments or [], "notes": e.notes, "source_id": e.source_id,
    }


def calendar(session: Session, start: date | None = None, end: date | None = None, region: str | None = None,
             min_importance: int = 1, kind: str | None = None) -> dict:
    as_of = market_as_of(session) or date.today()
    start = start or as_of - timedelta(days=30)
    end = end or as_of + timedelta(days=30)
    stmt = (select(m.EconomicEvent)
            .where(m.EconomicEvent.scheduled_at >= datetime.combine(start, datetime.min.time()))
            .where(m.EconomicEvent.scheduled_at <= datetime.combine(end, datetime.max.time()))
            .where(m.EconomicEvent.importance >= min_importance)
            .order_by(m.EconomicEvent.scheduled_at))
    if region:
        stmt = stmt.where(m.EconomicEvent.region.in_(region.split(",")))
    if kind:
        stmt = stmt.where(m.EconomicEvent.kind.in_(kind.split(",")))
    srcs = sources(session)
    events = list(session.scalars(stmt))
    src = srcs.get(events[0].source_id) if events else None
    return {"as_of": as_of.isoformat(), "start": start.isoformat(), "end": end.isoformat(),
            "events": [event_dict(e, as_of) for e in events],
            "provenance": provenance(src, as_of)}
