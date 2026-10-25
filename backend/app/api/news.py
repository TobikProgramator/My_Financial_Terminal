"""Intelligence feed API: ranked stories, article intelligence, briefing, per-user state, preferences, views.

Reads stored articles only. ``POST /intelligence/refresh`` asks the backend to poll stale news sources now, at most
once per ``REFRESH_COOLDOWN``; nothing on the page calls a provider directly. Ownership follows the watchlists:
signed-in users see only their own states, preferences and views; guests share the anonymous workspace.
"""

import threading
import time
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings, get_settings
from app.db import get_session
from app.ingestion.pipeline import refresh_news
from app.services import auth, news_feed

router = APIRouter(prefix="/intelligence", tags=["intelligence"])
REFRESH_COOLDOWN = 120.0
_refresh_lock = threading.Lock()
_last_refresh: float | None = None  # monotonic time of the last manual refresh; None = never


def _csv(v: str | None) -> list[str] | None:
    return [x for x in v.split(",") if x] if v else None


@router.get("/feed")
def feed(
    q: str | None = None,
    topics: str | None = None,
    regions: str | None = None,
    publishers: str | None = None,
    sources: str | None = None,
    days: int = Query(7, ge=1, le=90),
    date_from: date | None = None,
    date_to: date | None = None,
    sort: str | None = None,
    saved_only: bool = False,
    unread_only: bool = False,
    show_hidden: bool = False,
    instrument: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    out = news_feed.feed(
        session,
        settings,
        user,
        q=q,
        topics=_csv(topics),
        regions=_csv(regions),
        publishers=_csv(publishers),
        sources_=_csv(sources),
        days=days,
        date_from=date_from,
        date_to=date_to,
        sort=sort,
        saved_only=saved_only,
        unread_only=unread_only,
        show_hidden=show_hidden,
        instrument=instrument,
        limit=limit,
        offset=offset,
    )
    session.commit()  # preferences row created on first use
    return out


@router.get("/articles/{article_id}")
def article(
    article_id: str,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    out = news_feed.article(session, settings, user, article_id)
    if out is None:
        raise HTTPException(404, "Article not found (it may have expired under the source's retention rules)")
    return out


class StateIn(BaseModel):
    saved: bool | None = None
    read: bool | None = None
    hidden: bool | None = None
    note: str | None = Field(default=None, max_length=4000)


@router.post("/articles/{article_id}/state")
def set_state(
    article_id: str,
    body: StateIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    out = news_feed.set_state(session, user, article_id, body.model_dump(exclude_none=True))
    if out is None:
        raise HTTPException(404, "Article not found")
    return out


@router.get("/briefing")
def briefing(
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    out = news_feed.briefing(session, settings, user)
    session.commit()
    return out


class PrefsIn(BaseModel):
    followed_topics: list[str] | None = None
    followed_regions: list[str] | None = None
    default_sort: str | None = None
    context_level: str | None = None
    prioritise_watchlist: bool | None = None


@router.get("/preferences")
def get_prefs(session: Session = Depends(get_session), user: m.User | None = Depends(auth.get_current_user_optional)):
    out = news_feed.prefs_out(news_feed.preferences(session, user))
    session.commit()
    return out


@router.put("/preferences")
def put_prefs(
    body: PrefsIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    return news_feed.update_preferences(session, user, body.model_dump(exclude_none=True))


class ViewIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    filters: dict = Field(default_factory=dict)


@router.get("/views")
def views(session: Session = Depends(get_session), user: m.User | None = Depends(auth.get_current_user_optional)):
    return {"items": news_feed.list_views(session, user)}


@router.post("/views", status_code=201)
def create_view(
    body: ViewIn, session: Session = Depends(get_session), user: m.User | None = Depends(auth.get_current_user_optional)
):
    return news_feed.create_view(session, user, body.name, body.filters)


@router.delete("/views/{view_id}", status_code=204)
def delete_view(
    view_id: int, session: Session = Depends(get_session), user: m.User | None = Depends(auth.get_current_user_optional)
):
    if not news_feed.delete_view(session, user, view_id):
        raise HTTPException(404, "View not found")


@router.post("/refresh")
def refresh(session: Session = Depends(get_session), settings: Settings = Depends(get_settings)):
    """Poll stale news sources now. Cool-down protects provider quotas; concurrent requests share one run."""
    global _last_refresh
    if not _refresh_lock.acquire(blocking=False):
        return {
            "started": False,
            "reason": "A refresh is already running.",
            "sources": news_feed.news_sources(session, settings),
        }
    try:
        # monotonic() starts at an arbitrary point (boot time on Linux), so "never" can't be 0.0
        wait = 0.0 if _last_refresh is None else REFRESH_COOLDOWN - (time.monotonic() - _last_refresh)
        if wait > 0:
            return {
                "started": False,
                "reason": f"Refreshed less than {int(REFRESH_COOLDOWN // 60)} minutes ago; next in {int(wait)} s.",
                "sources": news_feed.news_sources(session, settings),
            }
        _last_refresh = time.monotonic()
        runs = refresh_news(session, settings, only_stale=False)
        return {
            "started": True,
            "runs": [{"source_id": r.source_id, "status": r.status, "message": r.message} for r in runs],
            "sources": news_feed.news_sources(session, settings),
        }
    finally:
        _refresh_lock.release()
