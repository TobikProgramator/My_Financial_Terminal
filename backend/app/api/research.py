from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_session
from app.services import housing_finance, intelligence, macro, realestate

router = APIRouter(tags=["research"])


@router.get("/news")
def list_news(category: str | None = None, instrument: str | None = None, session: Session = Depends(get_session)):
    return {"items": intelligence.list_items(session, category, instrument, full=True)}


@router.get("/news/{item_id}")
def get_news(item_id: str, session: Session = Depends(get_session)):
    item = intelligence.get_item(session, item_id)
    if item is None:
        raise HTTPException(404, "News item not found")
    return item


@router.get("/indicators")
def list_indicators(region: str | None = None, category: str | None = None, session: Session = Depends(get_session)):
    return {"items": macro.list_indicators(session, region, category)}


@router.get("/indicators/{indicator_id}")
def get_indicator(indicator_id: str, session: Session = Depends(get_session)):
    d = macro.get_indicator(session, indicator_id)
    if d is None:
        raise HTTPException(404, "Indicator not found")
    return d


@router.get("/calendar")
def get_calendar(start: date | None = None, end: date | None = None, region: str | None = None,
                 min_importance: int = 1, kind: str | None = None, session: Session = Depends(get_session)):
    return macro.calendar(session, start, end, region, min_importance, kind)


@router.get("/real-estate/overview")
def re_overview(session: Session = Depends(get_session)):
    return realestate.overview(session)


@router.get("/real-estate/housing-finance")
def re_housing_finance(session: Session = Depends(get_session), settings: Settings = Depends(get_settings)):
    """ČNB ARAD new housing loans and derived figures, from storage (no upstream call)."""
    return housing_finance.overview(session, settings)


@router.get("/real-estate/regions/{region_id}")
def re_region(region_id: str, session: Session = Depends(get_session)):
    d = realestate.region_detail(session, region_id)
    if d is None:
        raise HTTPException(404, "Region not found")
    return d
