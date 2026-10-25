"""Property listings (Realitní pes, through the backend only), provider status and saved properties.

Listing endpoints call the provider only when the cached answer is missing or expired, or when the caller
passes ``refresh=true``. Errors carry ``{"code", "message"}``; messages never include the API token.
"""

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings, get_settings
from app.db import get_session
from app.services import auth, listings
from app.services.listings import InvalidQuery, ProviderFailure

router = APIRouter(prefix="/real-estate", tags=["real-estate"])

HTTP_FOR = {"not_configured": 503, "unauthorized": 502, "forbidden": 502, "plan_limit": 403, "not_found": 404,
            "invalid_request": 400, "quota_exceeded": 429, "reserve_reached": 429, "query_timeout": 504,
            "timeout": 504, "network": 503, "provider_error": 503, "malformed": 502}


def _fail(exc: Exception) -> HTTPException:
    if isinstance(exc, InvalidQuery):
        return HTTPException(422, {"code": "invalid_query", "message": f"Invalid filters: {exc}",
                                   "problems": [{"param": p, "message": msg} for p, msg in exc.problems]})
    assert isinstance(exc, ProviderFailure)
    return HTTPException(HTTP_FOR.get(exc.code, 503), {"code": exc.code, "message": exc.message,
                                                       "request_id": exc.request_id})


def _filters(request: Request) -> tuple[dict, bool]:
    q = dict(request.query_params)
    refresh = q.pop("refresh", "false").lower() == "true"
    return q, refresh


@router.get("/provider")
def provider_status(session: Session = Depends(get_session), settings: Settings = Depends(get_settings)):
    return listings.status(session, settings)


@router.post("/provider/test")
def provider_test(session: Session = Depends(get_session), settings: Settings = Depends(get_settings)):
    return listings.check_connection(session, settings)


@router.get("/listings")
def search_listings(request: Request, session: Session = Depends(get_session),
                    settings: Settings = Depends(get_settings)):
    filters, refresh = _filters(request)
    try:
        return listings.search(session, settings, filters, refresh)
    except (InvalidQuery, ProviderFailure) as exc:
        raise _fail(exc) from None


@router.get("/listings/recent")
def recent_listings(session: Session = Depends(get_session), settings: Settings = Depends(get_settings)):
    return {"items": listings.recent_searches(session, settings)}


@router.get("/listings/{offer_id}")
def listing_detail(offer_id: str, refresh: bool = False, session: Session = Depends(get_session),
                   settings: Settings = Depends(get_settings)):
    try:
        return listings.detail(session, settings, offer_id, refresh)
    except (InvalidQuery, ProviderFailure) as exc:
        raise _fail(exc) from None


@router.get("/rental-analysis")
def rental_analysis(request: Request, session: Session = Depends(get_session),
                    settings: Settings = Depends(get_settings)):
    filters, refresh = _filters(request)
    try:
        return listings.rental_analysis(session, settings, filters, refresh)
    except (InvalidQuery, ProviderFailure) as exc:
        raise _fail(exc) from None


# ---------------------------------------------------------------- saved properties (user-owned)

class SavedIn(BaseModel):
    offer_id: str = Field(min_length=1, max_length=128)
    offer_type: str | None = Field(default=None, max_length=16)
    title: str | None = Field(default=None, max_length=300)
    location: str | None = Field(default=None, max_length=200)
    price_total: float | None = Field(default=None, gt=0)
    living_area: float | None = Field(default=None, gt=0)
    note: str = Field(default="", max_length=2000)


def _owner(user: m.User | None):
    return m.SavedProperty.user_id == user.id if user else m.SavedProperty.user_id.is_(None)


def _out(p: m.SavedProperty) -> dict:
    return {"id": p.id, "offer_id": p.offer_id, "offer_type": p.offer_type, "title": p.title, "location": p.location,
            "price_total": p.price_total, "living_area": p.living_area, "note": p.note,
            "saved_at": p.saved_at.isoformat() + "Z" if p.saved_at else None}


@router.get("/saved")
def list_saved(session: Session = Depends(get_session), user: m.User | None = Depends(auth.get_current_user_optional)):
    rows = session.scalars(select(m.SavedProperty).where(_owner(user)).order_by(m.SavedProperty.saved_at.desc()))
    return {"items": [_out(p) for p in rows]}


@router.post("/saved", status_code=201)
def save_property(body: SavedIn, session: Session = Depends(get_session),
                  user: m.User | None = Depends(auth.get_current_user_optional)):
    existing = session.scalar(select(m.SavedProperty).where(_owner(user), m.SavedProperty.offer_id == body.offer_id))
    if existing is not None:
        return _out(existing)
    p = m.SavedProperty(user_id=user.id if user else None, **body.model_dump())
    session.add(p)
    session.commit()
    session.refresh(p)
    return _out(p)


@router.delete("/saved/{saved_id}", status_code=204)
def delete_saved(saved_id: int, session: Session = Depends(get_session),
                 user: m.User | None = Depends(auth.get_current_user_optional)):
    p = session.get(m.SavedProperty, saved_id)
    if p is None or p.user_id != (user.id if user else None):
        raise HTTPException(404, "Saved property not found")
    session.delete(p)
    session.commit()
