"""Authentication service: Google OAuth 2.0 / OpenID Connect and secure session management."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.db import get_session

log = logging.getLogger("fi.auth")

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"
SESSION_COOKIE_NAME = "tsfi_session"


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def create_oauth_state(secret_key: str, return_to: str = "/") -> str:
    """Create a signed, time-limited state token protecting against CSRF."""
    payload = {
        "nonce": secrets.token_hex(16),
        "return_to": return_to or "/",
        "ts": int(time.time()),
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    sig = hmac.new(secret_key.encode("utf-8"), raw, hashlib.sha256).digest()
    return f"{base64.urlsafe_b64encode(raw).decode('utf-8')}.{base64.urlsafe_b64encode(sig).decode('utf-8')}"


def verify_oauth_state(secret_key: str, state: str, max_age_seconds: int = 600) -> str | None:
    """Verify state token signature and expiry; returns return_to on success, None on failure."""
    try:
        parts = state.split(".")
        if len(parts) != 2:
            return None
        raw = base64.urlsafe_b64decode(parts[0].encode("utf-8"))
        sig = base64.urlsafe_b64decode(parts[1].encode("utf-8"))
        expected_sig = hmac.new(secret_key.encode("utf-8"), raw, hashlib.sha256).digest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        data = json.loads(raw.decode("utf-8"))
        if time.time() - data.get("ts", 0) > max_age_seconds:
            return None
        return data.get("return_to", "/")
    except Exception:
        return None


def get_google_auth_url(settings: Settings, return_to: str = "/") -> tuple[str, str]:
    """Generate the Google OAuth authorization URL and state parameter."""
    if not settings.google_configured:
        raise HTTPException(
            status_code=503,
            detail="Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env",
        )
    state = create_oauth_state(settings.session_secret_key, return_to)
    params = {
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "access_type": "offline",
        "prompt": "select_account",
        "state": state,
    }
    import urllib.parse

    query = urllib.parse.urlencode(params)
    return f"{GOOGLE_AUTH_URL}?{query}", state


async def exchange_google_code(settings: Settings, code: str) -> dict[str, Any]:
    """Exchange authorization code for tokens and fetch user profile from Google."""
    if not settings.google_configured:
        raise HTTPException(status_code=503, detail="Google OAuth is not configured.")

    async with httpx.AsyncClient(timeout=settings.http_timeout_seconds) as client:
        token_res = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": settings.google_redirect_uri,
                "grant_type": "authorization_code",
            },
            headers={"Accept": "application/json"},
        )
        if token_res.status_code != 200:
            log.warning("Google token exchange failed (%s): %s", token_res.status_code, token_res.text)
            raise HTTPException(status_code=400, detail="Failed to exchange authorization code with Google.")

        tokens = token_res.json()
        access_token = tokens.get("access_token")
        if not access_token:
            raise HTTPException(status_code=400, detail="Missing access token from Google.")

        userinfo_res = await client.get(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {access_token}", "Accept": "application/json"},
        )
        if userinfo_res.status_code != 200:
            log.warning("Google userinfo fetch failed (%s): %s", userinfo_res.status_code, userinfo_res.text)
            raise HTTPException(status_code=400, detail="Failed to retrieve profile information from Google.")

        return userinfo_res.json()


def seed_user_starter_data(session: Session, user_id: str) -> None:
    """Provision fresh personal starter workspace data for a newly registered user."""
    starters = [
        ("Core markets", ["SPX", "NDX", "SX5E", "BTC", "XAU", "BRENT", "EURUSD", "US10Y"]),
        ("Czech focus", ["PX", "CEZ", "KOMB", "ERBAG", "MONET", "EURCZK", "CZ10Y"]),
    ]
    for pos, (name, ids) in enumerate(starters):
        wl = m.Watchlist(user_id=user_id, name=name, position=pos)
        wl.items = [m.WatchlistItem(instrument_id=i, position=j) for j, i in enumerate(ids)]
        session.add(wl)

    session.add(
        m.SavedComparison(
            user_id=user_id,
            name="Equities vs gold vs bitcoin",
            instrument_ids=["SPX", "XAU", "BTC"],
            range="1Y",
        )
    )
    session.add(
        m.ResearchNote(
            user_id=user_id,
            instrument_id="NVDA",
            title="NVDA - AI capex thesis",
            body="Watch: data-centre revenue growth vs. hyperscaler capex guidance. Valuation check: P/E vs. "
            "5-year range. Next catalyst: Q3 results 19 Nov (see calendar).",
        )
    )


def upsert_user(
    session: Session,
    google_id: str,
    email: str,
    name: str,
    picture: str | None,
    email_verified: bool = True,
) -> tuple[m.User, bool]:
    """Create or update user record from Google profile info. Returns (user, is_new)."""
    now = utcnow()
    user = session.scalar(
        select(m.User).where((m.User.google_id == google_id) | (m.User.email == email.lower().strip()))
    )
    is_new = False
    if user is None:
        is_new = True
        user = m.User(
            id=f"usr_{uuid.uuid4().hex[:16]}",
            google_id=google_id,
            email=email.lower().strip(),
            email_verified=email_verified,
            name=name.strip() or "User",
            picture=picture,
            created_at=now,
            last_login_at=now,
        )
        session.add(user)
        session.flush()

        # Create default preferences
        pref = m.UserPreferences(
            user_id=user.id,
            display_currency="CZK",
            preferred_region="Czechia",
            default_landing_page="/",
            default_timeframe="1Y",
            chart_style="line",
            dashboard_layout=[],
        )
        session.add(pref)

        # Seed starter workspace data for this user
        seed_user_starter_data(session, user.id)
    else:
        # Update profile attributes on subsequent login
        user.google_id = google_id
        user.email = email.lower().strip()
        user.email_verified = email_verified
        if name.strip():
            user.name = name.strip()
        if picture:
            user.picture = picture
        user.last_login_at = now
        session.add(user)

        # Ensure preferences row exists
        if not user.preferences:
            pref = m.UserPreferences(user_id=user.id)
            session.add(pref)

    session.commit()
    session.refresh(user)
    return user, is_new


def create_user_session(session: Session, user: m.User, settings: Settings) -> m.UserSession:
    """Generate a high-entropy session token and persist to database."""
    token = secrets.token_urlsafe(48)
    now = utcnow()
    expires_at = now + timedelta(days=settings.session_expire_days)
    user_session = m.UserSession(
        id=token,
        user_id=user.id,
        created_at=now,
        last_seen_at=now,
        expires_at=expires_at,
    )
    session.add(user_session)
    session.commit()
    return user_session


def delete_user_session(session: Session, token: str) -> None:
    """Revoke a session token."""
    s = session.get(m.UserSession, token)
    if s is not None:
        session.delete(s)
        session.commit()


def extract_token(request: Request) -> str | None:
    """Extract session token from cookie or Authorization header."""
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def get_current_user_optional(
    request: Request,
    session: Session = Depends(get_session),
) -> m.User | None:
    """Retrieve current user from session token if valid, otherwise None."""
    token = extract_token(request)
    if not token:
        return None

    user_session = session.get(m.UserSession, token)
    if user_session is None:
        return None

    now = utcnow()
    if user_session.expires_at < now:
        session.delete(user_session)
        session.commit()
        return None

    # Refresh last seen at most once every 30 minutes
    if (now - user_session.last_seen_at).total_seconds() > 1800:
        user_session.last_seen_at = now
        session.commit()

    return user_session.user


def get_current_user(user: m.User | None = Depends(get_current_user_optional)) -> m.User:
    """Require authenticated user; raises HTTP 401 if not authenticated."""
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required. Please sign in with Google.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
