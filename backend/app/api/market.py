from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import get_session
from app.services import analytics, compare, dashboard, market

router = APIRouter(tags=["market"])


@router.get("/dashboard")
def get_dashboard(session: Session = Depends(get_session)):
    return dashboard.dashboard(session)


@router.get("/instruments")
def list_instruments(
    q: str | None = None,
    asset_class: str | None = Query(None, description="Comma-separated asset classes"),
    region: str | None = None,
    sort: str = "default",
    order: str = Query("desc", pattern="^(asc|desc)$"),
    session: Session = Depends(get_session),
):
    return {"items": market.list_instruments(session, q, asset_class, region, sort, order),
            "asset_classes": market.ASSET_CLASS_LABELS}


@router.get("/instruments/{instrument_id}")
def get_instrument(instrument_id: str, session: Session = Depends(get_session)):
    d = market.detail(session, instrument_id)
    if d is None:
        raise HTTPException(404, f"Instrument {instrument_id} not found")
    return d


@router.get("/instruments/{instrument_id}/history")
def get_history(instrument_id: str, range: str = "1Y", session: Session = Depends(get_session)):
    if range.upper() not in analytics.RANGES:
        raise HTTPException(422, f"range must be one of {', '.join(analytics.RANGES)}")
    h = market.history(session, instrument_id, range.upper())
    if h is None:
        raise HTTPException(404, f"Instrument {instrument_id} not found")
    return h


@router.get("/compare")
def get_compare(ids: str, range: str = "1Y", session: Session = Depends(get_session)):
    if range.upper() not in analytics.RANGES or range.upper() == "1D":
        raise HTTPException(422, "range must be one of 1W, 1M, 3M, 6M, YTD, 1Y, 3Y, 5Y, MAX")
    return compare.compare(session, ids.split(","), range.upper())
