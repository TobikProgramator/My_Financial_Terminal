"""User-owned state: watchlists, saved comparisons, research notes.

Data ownership is enforced: authenticated users access only their own items.
Unauthenticated users see and interact with the demo dataset (items with user_id=None).
"""

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m
from app.db import get_session
from app.ingestion.pipeline import seed_user_defaults
from app.services import auth
from app.services.market import summary
from app.services.series import cache

router = APIRouter(tags=["workspace"])


class WatchlistIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class ItemIn(BaseModel):
    instrument_id: str = Field(min_length=1, max_length=24)


class ComparisonIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    instrument_ids: list[str] = Field(min_length=1, max_length=8)
    range: str = "1Y"


class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(default="", max_length=20000)
    instrument_id: str | None = None


def _wl(session: Session, wl: m.Watchlist) -> dict:
    series = cache.get_all(session)
    items = []
    for it in wl.items:
        inst = session.get(m.Instrument, it.instrument_id)
        if inst is not None:
            items.append({
                **summary(inst, series.get(inst.id), 30),
                "added_at": it.added_at.isoformat() if it.added_at else None,
            })
    return {"id": wl.id, "name": wl.name, "position": wl.position, "items": items}


def _get_wl(session: Session, wid: int, user: m.User | None) -> m.Watchlist:
    wl = session.get(m.Watchlist, wid)
    expected_user_id = user.id if user else None
    if wl is None or wl.user_id != expected_user_id:
        raise HTTPException(404, "Watchlist not found")
    return wl


@router.get("/watchlists")
def list_watchlists(
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    stmt = (
        select(m.Watchlist)
        .where(m.Watchlist.user_id == expected_user_id if expected_user_id else m.Watchlist.user_id.is_(None))
        .order_by(m.Watchlist.position, m.Watchlist.id)
    )
    rows = session.scalars(stmt).all()
    return {"items": [_wl(session, w) for w in rows]}


@router.post("/watchlists", status_code=201)
def create_watchlist(
    body: WatchlistIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    pos_stmt = select(func.max(m.Watchlist.position)).where(
        m.Watchlist.user_id == expected_user_id if expected_user_id else m.Watchlist.user_id.is_(None)
    )
    pos = (session.scalar(pos_stmt) or 0) + 1
    wl = m.Watchlist(user_id=expected_user_id, name=body.name.strip(), position=pos)
    session.add(wl)
    session.commit()
    return _wl(session, wl)


@router.patch("/watchlists/{wid}")
def rename_watchlist(
    wid: int,
    body: WatchlistIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    wl = _get_wl(session, wid, user)
    wl.name = body.name.strip()
    session.commit()
    return _wl(session, wl)


@router.delete("/watchlists/{wid}", status_code=204)
def delete_watchlist(
    wid: int,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    session.delete(_get_wl(session, wid, user))
    session.commit()
    return Response(status_code=204)


@router.post("/watchlists/{wid}/items", status_code=201)
def add_item(
    wid: int,
    body: ItemIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    wl = _get_wl(session, wid, user)
    iid = body.instrument_id.upper()
    if session.get(m.Instrument, iid) is None:
        raise HTTPException(404, f"Instrument {iid} not found")
    if any(i.instrument_id == iid for i in wl.items):
        raise HTTPException(409, f"{iid} is already in {wl.name}")
    wl.items.append(m.WatchlistItem(instrument_id=iid, position=len(wl.items)))
    session.commit()
    session.refresh(wl)
    return _wl(session, wl)


@router.delete("/watchlists/{wid}/items/{instrument_id}")
def remove_item(
    wid: int,
    instrument_id: str,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    wl = _get_wl(session, wid, user)
    item = next((i for i in wl.items if i.instrument_id == instrument_id.upper()), None)
    if item is None:
        raise HTTPException(404, "Item not in watchlist")
    wl.items.remove(item)
    session.commit()
    session.refresh(wl)
    return _wl(session, wl)


@router.get("/workspace/comparisons")
def list_comparisons(
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    cond = (
        m.SavedComparison.user_id == expected_user_id
        if expected_user_id
        else m.SavedComparison.user_id.is_(None)
    )
    stmt = select(m.SavedComparison).where(cond).order_by(m.SavedComparison.id.desc())
    rows = session.scalars(stmt).all()
    return {
        "items": [
            {
                "id": c.id,
                "name": c.name,
                "instrument_ids": c.instrument_ids,
                "range": c.range,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in rows
        ]
    }


@router.post("/workspace/comparisons", status_code=201)
def save_comparison(
    body: ComparisonIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    c = m.SavedComparison(
        user_id=expected_user_id,
        name=body.name.strip(),
        instrument_ids=[i.upper() for i in body.instrument_ids],
        range=body.range.upper(),
    )
    session.add(c)
    session.commit()
    return {"id": c.id, "name": c.name, "instrument_ids": c.instrument_ids, "range": c.range}


@router.delete("/workspace/comparisons/{cid}", status_code=204)
def delete_comparison(
    cid: int,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    c = session.get(m.SavedComparison, cid)
    if c is None or c.user_id != expected_user_id:
        raise HTTPException(404, "Comparison not found")
    session.delete(c)
    session.commit()
    return Response(status_code=204)


def _note(n: m.ResearchNote) -> dict:
    return {
        "id": n.id,
        "title": n.title,
        "body": n.body,
        "instrument_id": n.instrument_id,
        "created_at": n.created_at.isoformat() if n.created_at else None,
        "updated_at": n.updated_at.isoformat() if n.updated_at else None,
    }


@router.get("/workspace/notes")
def list_notes(
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    stmt = (
        select(m.ResearchNote)
        .where(m.ResearchNote.user_id == expected_user_id if expected_user_id else m.ResearchNote.user_id.is_(None))
        .order_by(m.ResearchNote.updated_at.desc(), m.ResearchNote.id.desc())
    )
    rows = session.scalars(stmt).all()
    return {"items": [_note(n) for n in rows]}


@router.post("/workspace/notes", status_code=201)
def create_note(
    body: NoteIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    iid = body.instrument_id.upper() if body.instrument_id else None
    if iid and session.get(m.Instrument, iid) is None:
        raise HTTPException(404, f"Instrument {iid} not found")
    n = m.ResearchNote(user_id=expected_user_id, title=body.title.strip(), body=body.body, instrument_id=iid)
    session.add(n)
    session.commit()
    return _note(n)


@router.put("/workspace/notes/{nid}")
def update_note(
    nid: int,
    body: NoteIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    n = session.get(m.ResearchNote, nid)
    if n is None or n.user_id != expected_user_id:
        raise HTTPException(404, "Note not found")
    n.title, n.body = body.title.strip(), body.body
    n.instrument_id = body.instrument_id.upper() if body.instrument_id else None
    session.commit()
    session.refresh(n)
    return _note(n)


@router.delete("/workspace/notes/{nid}", status_code=204)
def delete_note(
    nid: int,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    expected_user_id = user.id if user else None
    n = session.get(m.ResearchNote, nid)
    if n is None or n.user_id != expected_user_id:
        raise HTTPException(404, "Note not found")
    session.delete(n)
    session.commit()
    return Response(status_code=204)


@router.post("/demo/reset")
def reset_demo(
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    """Restore starter watchlists, comparison and note (market data is untouched)."""
    if user:
        # Delete only this user's workspace items and re-seed starter items
        user_wls = session.scalars(select(m.Watchlist).where(m.Watchlist.user_id == user.id)).all()
        for w in user_wls:
            session.delete(w)
        user_comps = session.scalars(select(m.SavedComparison).where(m.SavedComparison.user_id == user.id)).all()
        for c in user_comps:
            session.delete(c)
        user_notes = session.scalars(select(m.ResearchNote).where(m.ResearchNote.user_id == user.id)).all()
        for n in user_notes:
            session.delete(n)
        session.flush()
        auth.seed_user_starter_data(session, user.id)
        session.commit()
    else:
        seed_user_defaults(session)
    return {"status": "ok"}
