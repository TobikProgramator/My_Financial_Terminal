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
def get_history(instrument_id: str, range: str = "1Y", interval: str = Query("D", pattern="^[DWM]$"),
                sma: str = "", session: Session = Depends(get_session)):
    if range.upper() not in analytics.RANGES:
        raise HTTPException(422, f"range must be one of {', '.join(analytics.RANGES)}")
    try:
        periods = tuple(sorted({int(x) for x in sma.split(",") if x.strip()}))
    except ValueError as exc:
        raise HTTPException(422, "sma must be a comma-separated list of periods") from exc
    if any(p not in market.SMA_PERIODS for p in periods):
        raise HTTPException(422, f"sma periods must be among {market.SMA_PERIODS}")
    h = market.history(session, instrument_id, range.upper(), interval, periods)
    if h is None:
        raise HTTPException(404, f"Instrument {instrument_id} not found")
    return h


@router.get("/compare")
def get_compare(ids: str, range: str = "1Y", currency: str | None = None, benchmark: str | None = None,
                window: int = Query(63, ge=20, le=252), session: Session = Depends(get_session)):
    if range.upper() not in analytics.RANGES or range.upper() == "1D":
        raise HTTPException(422, "range must be one of 1W, 1M, 3M, 6M, YTD, 1Y, 3Y, 5Y, MAX")
    if currency and currency.upper() not in compare.CURRENCIES:
        raise HTTPException(422, f"currency must be one of {', '.join(compare.CURRENCIES)}")
    return compare.compare(session, ids.split(","), range.upper(), currency.upper() if currency else None,
                           benchmark, window)
