from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.config import get_settings
from app.db import get_session
from app.ingestion.pipeline import refresh_real
from app.services import coverage
from app.services.market import market_freshness

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/meta")
def meta(session: Session = Depends(get_session)):
    srcs = list(session.scalars(select(m.DataSource)))
    runs = list(session.scalars(select(m.IngestionRun).order_by(m.IngestionRun.id.desc()).limit(10)))
    used = set(session.scalars(select(m.PriceBar.source_id).distinct())) | \
        set(session.scalars(select(m.IndicatorObservation.source_id).distinct())) | \
        set(session.scalars(select(m.NewsItem.source_id).distinct()))
    real_in_use = [s for s in srcs if not s.is_demo and s.id in used]
    any_demo = any(s.is_demo and s.id in used for s in srcs)
    catalogue = coverage.catalogue()
    enabled = {c["source_id"] for c in catalogue if c["enabled"]}
    fresh = market_freshness(session)
    return {
        # demo: everything simulated; mixed: some series real; real: no simulated series in use
        "mode": "demo" if not real_in_use else ("mixed" if any_demo else "real"),
        "demo_data": get_settings().demo_data,
        # sections with something to show; the UI hides the rest
        "features": {
            "real_estate": session.scalar(select(m.ReSeries.region_id).limit(1)) is not None,
            "calendar_events": session.scalar(select(m.EconomicEvent.id).limit(1)) is not None,
            "news": session.scalar(select(m.NewsItem.id).limit(1)) is not None,
        },
        "real_sources": [s.id for s in real_in_use],
        "provider_errors": [{"source_id": s.id, "name": s.name, "error": s.last_error} for s in srcs
                            if s.last_error and s.id in enabled],
        "coverage": catalogue,
        # the date most prices are from, its age, and whether that is older than end-of-day data may be
        "as_of": fresh["as_of"].isoformat() if fresh["as_of"] else None,
        "as_of_age_days": fresh["age_days"],
        "as_of_stale": fresh["stale"],
        "sources": [{"id": s.id, "name": s.name, "kind": s.kind, "is_demo": s.is_demo, "freshness": s.freshness,
                     "url": s.url, "license_note": s.license_note,
                     "last_success_at": s.last_success_at.isoformat() if s.last_success_at else None,
                     "last_error": s.last_error, "in_use": s.id in used} for s in srcs],
        "ingestion_runs": [{"id": r.id, "source_id": r.source_id, "status": r.status, "records": r.records,
                            "rejected": r.rejected, "message": r.message,
                            "started_at": r.started_at.isoformat()} for r in runs],
        "providers": {c["source_id"]: {
            "enabled": c["enabled"], "setting": c["setting"],
            "description": f"{c['name']}: " + ", ".join(c["instruments"] + c["indicators"])} for c in catalogue},
    }


@router.post("/refresh")
def refresh(session: Session = Depends(get_session)):
    """Re-fetch every enabled real source now. Failures are recorded per source and never remove data."""
    runs = refresh_real(session, get_settings())
    return {"runs": [{"source_id": r.source_id, "status": r.status, "records": r.records, "message": r.message}
                     for r in runs]}


@router.get("/search")
def search(q: str, limit: int = 12, session: Session = Depends(get_session)):
    ql = q.lower().strip()
    if not ql:
        return {"items": []}
    out = []
    for i in session.scalars(select(m.Instrument)):
        hay = f"{i.id} {i.symbol} {i.name} {i.sector or ''}".lower()
        if ql in hay:
            rank = 0 if i.id.lower().startswith(ql) or i.symbol.lower().startswith(ql) else 1
            out.append((rank, {"type": "instrument", "id": i.id, "label": i.name,
                               "sub": f"{i.symbol} · {i.asset_class}", "href": f"/asset/{i.id}"}))
    for ind in session.scalars(select(m.Indicator)):
        if ql in f"{ind.id} {ind.name}".lower():
            out.append((2, {"type": "indicator", "id": ind.id, "label": ind.name, "sub": f"{ind.region} · indicator",
                            "href": f"/calendar?indicator={ind.id}"}))
    for r in session.scalars(select(m.RealEstateRegion)):
        if ql in f"{r.name} {r.name_local} {r.capital_city}".lower():
            out.append((3, {"type": "region", "id": r.id, "label": f"{r.name} real estate", "sub": r.name_local,
                            "href": f"/real-estate?region={r.id}"}))
    for n in session.scalars(select(m.NewsItem).order_by(m.NewsItem.published_at.desc())):
        if ql in f"{n.headline} {n.summary}".lower():
            out.append((4, {"type": "news", "id": n.id, "label": n.headline, "sub": "intelligence",
                            "href": f"/intelligence?item={n.id}"}))
    out.sort(key=lambda x: (x[0], x[1]["label"]))
    return {"items": [o for _, o in out[:limit]]}
