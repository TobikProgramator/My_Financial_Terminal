"""Authentication and account management endpoints."""

from __future__ import annotations

import hashlib
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings, get_settings
from app.db import get_session
from app.services import auth

log = logging.getLogger("fi.api.auth")

router = APIRouter(prefix="", tags=["auth"])


class GoogleCallbackIn(BaseModel):
    code: str
    state: str | None = None


class DevLoginIn(BaseModel):
    email: str = Field(default="analyst@ts-fi.internal")
    name: str = Field(default="Research Analyst")
    picture: str | None = Field(default=None)


class PreferencesIn(BaseModel):
    display_currency: str | None = Field(default=None, pattern="^(CZK|EUR|USD)$")
    preferred_region: str | None = Field(default=None, pattern="^(Czechia|Europe|Global)$")
    default_landing_page: str | None = Field(default=None, max_length=64)
    default_timeframe: str | None = Field(default=None, pattern="^(1D|1W|1M|3M|6M|YTD|1Y|3Y|5Y|MAX)$")
    chart_style: str | None = Field(default=None, pattern="^(line|area|candles|bars)$")
    dashboard_layout: list[str] | None = None


def _pref_dict(p: m.UserPreferences | None) -> dict[str, Any]:
    if p is None:
        return {
            "display_currency": "CZK",
            "preferred_region": "Czechia",
            "default_landing_page": "/",
            "default_timeframe": "1Y",
            "chart_style": "line",
            "dashboard_layout": [],
            "updated_at": None,
        }
    return {
        "display_currency": p.display_currency,
        "preferred_region": p.preferred_region,
        "default_landing_page": p.default_landing_page,
        "default_timeframe": p.default_timeframe,
        "chart_style": p.chart_style,
        "dashboard_layout": p.dashboard_layout or [],
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


def _user_dict(u: m.User) -> dict[str, Any]:
    return {
        "id": u.id,
        "email": u.email,
        "email_verified": u.email_verified,
        "name": u.name,
        "picture": u.picture,
        "created_at": u.created_at.isoformat() if u.created_at else None,
        "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
        "provider": "google",
    }


def _set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        key=auth.SESSION_COOKIE_NAME,
        value=token,
        max_age=settings.session_expire_days * 86400,
        httponly=True,
        samesite="lax",
        secure=False,  # Set to False for local dev; works over http://localhost
        path="/",
    )


@router.get("/auth/config")
def auth_config(settings: Settings = Depends(get_settings)):
    """Return public configuration about authentication providers."""
    return {
        "google_configured": settings.google_configured,
        "google_client_id": settings.google_client_id if settings.google_configured else None,
        "redirect_uri": settings.google_redirect_uri,
        "dev_auth_enabled": settings.enable_dev_auth,
    }


@router.get("/auth/google/url")
def google_auth_url(
    return_to: str = "/",
    settings: Settings = Depends(get_settings),
):
    """Generate the Google OAuth 2.0 authorization URL and state token."""
    url, state = auth.get_google_auth_url(settings, return_to)
    return {"url": url, "state": state}


@router.post("/auth/google/callback")
async def google_auth_callback(
    body: GoogleCallbackIn,
    response: Response,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    """Handle the Google OAuth 2.0 callback by exchanging the authorization code."""
    return_to = "/"
    if body.state:
        verified_return = auth.verify_oauth_state(settings.session_secret_key, body.state)
        if verified_return:
            return_to = verified_return

    userinfo = await auth.exchange_google_code(settings, body.code)
    google_id = userinfo.get("sub")
    email = userinfo.get("email")
    if not google_id or not email:
        raise HTTPException(status_code=400, detail="Invalid profile payload received from Google.")

    name = userinfo.get("name") or email.split("@")[0]
    picture = userinfo.get("picture")
    email_verified = bool(userinfo.get("email_verified", True))

    user, _is_new = auth.upsert_user(
        session=session,
        google_id=google_id,
        email=email,
        name=name,
        picture=picture,
        email_verified=email_verified,
    )
    user_session = auth.create_user_session(session, user, settings)
    _set_session_cookie(response, user_session.id, settings)

    return {
        "user": _user_dict(user),
        "preferences": _pref_dict(user.preferences),
        "session_token": user_session.id,
        "return_to": return_to,
    }


@router.post("/auth/dev-login")
def dev_login(
    body: DevLoginIn,
    response: Response,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    """Development/testing login endpoint available when Google credentials are not yet set."""
    if not settings.enable_dev_auth:
        raise HTTPException(status_code=403, detail="Development authentication is disabled.")

    email = body.email.strip().lower()
    google_id = f"dev_{hashlib.sha256(email.encode('utf-8')).hexdigest()[:24]}"
    user, _ = auth.upsert_user(
        session=session,
        google_id=google_id,
        email=email,
        name=body.name.strip() or "Analyst",
        picture=body.picture,
        email_verified=True,
    )
    user_session = auth.create_user_session(session, user, settings)
    _set_session_cookie(response, user_session.id, settings)

    return {
        "user": _user_dict(user),
        "preferences": _pref_dict(user.preferences),
        "session_token": user_session.id,
    }


@router.get("/auth/me")
def auth_me(user: m.User | None = Depends(auth.get_current_user_optional)):
    """Retrieve the currently authenticated user and preferences."""
    if user is None:
        return {"authenticated": False, "user": None, "preferences": None}
    return {
        "authenticated": True,
        "user": _user_dict(user),
        "preferences": _pref_dict(user.preferences),
    }


@router.post("/auth/logout")
def auth_logout(
    request: Request,
    response: Response,
    session: Session = Depends(get_session),
):
    """Sign out the current user and destroy their session."""
    token = auth.extract_token(request)
    if token:
        auth.delete_user_session(session, token)
    response.delete_cookie(key=auth.SESSION_COOKIE_NAME, path="/")
    return {"status": "ok"}


@router.get("/account")
def get_account(
    user: m.User = Depends(auth.get_current_user),
    session: Session = Depends(get_session),
):
    """Retrieve full account details, preferences, and user data summary."""
    watchlists_count = session.scalar(
        select(func.count(m.Watchlist.id)).where(m.Watchlist.user_id == user.id)
    ) or 0
    comparisons_count = session.scalar(
        select(func.count(m.SavedComparison.id)).where(m.SavedComparison.user_id == user.id)
    ) or 0
    notes_count = session.scalar(
        select(func.count(m.ResearchNote.id)).where(m.ResearchNote.user_id == user.id)
    ) or 0

    return {
        "profile": _user_dict(user),
        "preferences": _pref_dict(user.preferences),
        "counts": {
            "watchlists": watchlists_count,
            "comparisons": comparisons_count,
            "notes": notes_count,
        },
        "provider": {
            "name": "Google",
            "type": "OAuth 2.0 / OpenID Connect",
            "email_verified": user.email_verified,
        },
    }


@router.patch("/account/preferences")
def update_preferences(
    body: PreferencesIn,
    user: m.User = Depends(auth.get_current_user),
    session: Session = Depends(get_session),
):
    """Update user preferences."""
    pref = user.preferences
    if pref is None:
        pref = m.UserPreferences(user_id=user.id)
        session.add(pref)

    if body.display_currency is not None:
        pref.display_currency = body.display_currency
    if body.preferred_region is not None:
        pref.preferred_region = body.preferred_region
    if body.default_landing_page is not None:
        pref.default_landing_page = body.default_landing_page
    if body.default_timeframe is not None:
        pref.default_timeframe = body.default_timeframe
    if body.chart_style is not None:
        pref.chart_style = body.chart_style
    if body.dashboard_layout is not None:
        pref.dashboard_layout = body.dashboard_layout

    pref.updated_at = auth.utcnow()
    session.commit()
    session.refresh(pref)
    return _pref_dict(pref)


@router.get("/account/export")
def export_user_data(
    user: m.User = Depends(auth.get_current_user),
    session: Session = Depends(get_session),
):
    """Export all user-owned data (profile, preferences, watchlists, comparisons, notes, chart drawings)."""
    watchlists = session.scalars(
        select(m.Watchlist).where(m.Watchlist.user_id == user.id).order_by(m.Watchlist.position)
    ).all()

    wl_export = []
    for w in watchlists:
        wl_export.append({
            "id": w.id,
            "name": w.name,
            "position": w.position,
            "created_at": w.created_at.isoformat() if w.created_at else None,
            "items": [
                {
                    "instrument_id": item.instrument_id,
                    "position": item.position,
                    "added_at": item.added_at.isoformat() if item.added_at else None,
                }
                for item in w.items
            ],
        })

    comparisons = session.scalars(
        select(m.SavedComparison).where(m.SavedComparison.user_id == user.id).order_by(m.SavedComparison.id.desc())
    ).all()
    comp_export = [
        {
            "id": c.id,
            "name": c.name,
            "instrument_ids": c.instrument_ids,
            "range": c.range,
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c in comparisons
    ]

    notes = session.scalars(
        select(m.ResearchNote).where(m.ResearchNote.user_id == user.id).order_by(m.ResearchNote.id.desc())
    ).all()
    notes_export = [
        {
            "id": n.id,
            "instrument_id": n.instrument_id,
            "title": n.title,
            "body": n.body,
            "created_at": n.created_at.isoformat() if n.created_at else None,
            "updated_at": n.updated_at.isoformat() if n.updated_at else None,
        }
        for n in notes
    ]

    layouts = session.scalars(
        select(m.ChartLayout).where(m.ChartLayout.user_id == user.id).order_by(m.ChartLayout.instrument_id)
    ).all()
    layouts_export = [
        {
            "instrument_id": c.instrument_id,
            "drawings": c.drawings or [],
            "settings": c.settings or {},
            "revision": c.revision,
            "updated_at": c.updated_at.isoformat() if c.updated_at else None,
        }
        for c in layouts
    ]

    return {
        "version": "1.0",
        "exported_at": auth.utcnow().isoformat(),
        "user": _user_dict(user),
        "preferences": _pref_dict(user.preferences),
        "watchlists": wl_export,
        "saved_comparisons": comp_export,
        "research_notes": notes_export,
        "chart_layouts": layouts_export,
    }


@router.delete("/account", status_code=204)
def delete_account(
    response: Response,
    user: m.User = Depends(auth.get_current_user),
    session: Session = Depends(get_session),
):
    """Permanently delete user account and all user-owned data."""
    session.delete(user)
    session.commit()
    response.delete_cookie(key=auth.SESSION_COOKIE_NAME, path="/")
    return Response(status_code=204)
