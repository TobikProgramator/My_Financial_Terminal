from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.config import get_settings
from app.db import get_session
from app.services.market import market_as_of

router = APIRouter(tags=["system"])


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/meta")
def meta(session: Session = Depends(get_session)):
    srcs = list(session.scalars(select(m.DataSource)))
    runs = list(session.scalars(select(m.IngestionRun).order_by(m.IngestionRun.id.desc()).limit(10)))
    used = set(session.scalars(select(m.Instrument.source_id).distinct()))
    live_sources = [s for s in srcs if not s.is_demo and s.id in used and s.last_error is None]
    as_of = market_as_of(session)
    return {
        "mode": "mixed" if live_sources else "demo",
        "as_of": as_of.isoformat() if as_of else None,
        "sources": [{"id": s.id, "name": s.name, "kind": s.kind, "is_demo": s.is_demo, "freshness": s.freshness,
                     "url": s.url, "license_note": s.license_note,
                     "last_success_at": s.last_success_at.isoformat() if s.last_success_at else None,
                     "last_error": s.last_error, "in_use": s.id in used} for s in srcs],
        "ingestion_runs": [{"id": r.id, "source_id": r.source_id, "status": r.status, "records": r.records,
                            "rejected": r.rejected, "message": r.message,
                            "started_at": r.started_at.isoformat()} for r in runs],
        "providers": {"cnb_fx": {"enabled": get_settings().enable_cnb_fx,
                                 "description": "Czech National Bank daily FX fixing (EUR/CZK, USD/CZK)"}},
    }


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
    out.sort(key=lambda x: (x[0], x[1]["label"]))
    return {"items": [o for _, o in out[:limit]]}
