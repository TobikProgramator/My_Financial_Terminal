"""Economic indicators and the economic calendar."""

from __future__ import annotations

from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services.market import market_as_of, provenance, sources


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
        "provenance": provenance(srcs.get(ind.source_id), last.released_at if last else None),
    }
    if history:
        out["history"] = [{"period": o.period.isoformat(), "value": o.value,
                           "released_at": o.released_at.isoformat() if o.released_at else None} for o in obs]
        events = session.scalars(select(m.EconomicEvent).where(m.EconomicEvent.indicator_id == ind.id)
                                 .order_by(m.EconomicEvent.scheduled_at))
        out["events"] = [event_dict(e, market_as_of(session)) for e in events]
    return out


def list_indicators(session: Session, region: str | None = None, category: str | None = None) -> list[dict]:
    stmt = select(m.Indicator)
    if region:
        stmt = stmt.where(m.Indicator.region.in_(region.split(",")))
    if category:
        stmt = stmt.where(m.Indicator.category.in_(category.split(",")))
    srcs = sources(session)
    order = {"policy": 0, "inflation": 1, "growth": 2, "labour": 3, "housing": 4}
    rows = sorted(session.scalars(stmt), key=lambda i: (order.get(i.category, 9), i.region, i.name))
    return [indicator_summary(session, i, srcs) for i in rows]


def get_indicator(session: Session, indicator_id: str) -> dict | None:
    ind = session.get(m.Indicator, indicator_id.upper())
    return indicator_summary(session, ind, sources(session), history=True) if ind else None


def event_dict(e: m.EconomicEvent, as_of: date | None) -> dict:
    released = e.actual is not None or (as_of is not None and e.scheduled_at.date() <= as_of)
    surprise = None
    if e.actual is not None and e.consensus is not None:
        surprise = round(e.actual - e.consensus, 3)
    return {
        "id": e.id, "scheduled_at": e.scheduled_at.isoformat(), "region": e.region, "title": e.title,
        "kind": e.kind, "importance": e.importance, "indicator_id": e.indicator_id, "unit": e.unit,
        "previous": e.previous, "consensus": e.consensus, "actual": e.actual, "surprise": surprise,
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
