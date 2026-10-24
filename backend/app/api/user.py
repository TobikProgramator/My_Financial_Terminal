"""User-owned state: watchlists, saved comparisons, research notes.

Single-user for v1 (no authentication); state is persisted in the application database.
"""

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m
from app.db import get_session
from app.ingestion.pipeline import seed_user_defaults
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
            items.append({**summary(inst, series.get(inst.id), 30), "added_at": it.added_at.isoformat()
                          if it.added_at else None})
    return {"id": wl.id, "name": wl.name, "position": wl.position, "items": items}


def _get_wl(session: Session, wid: int) -> m.Watchlist:
    wl = session.get(m.Watchlist, wid)
    if wl is None:
        raise HTTPException(404, "Watchlist not found")
    return wl


@router.get("/watchlists")
def list_watchlists(session: Session = Depends(get_session)):
    rows = session.scalars(select(m.Watchlist).order_by(m.Watchlist.position, m.Watchlist.id))
    return {"items": [_wl(session, w) for w in rows]}


@router.post("/watchlists", status_code=201)
def create_watchlist(body: WatchlistIn, session: Session = Depends(get_session)):
    pos = (session.scalar(select(func.max(m.Watchlist.position))) or 0) + 1
    wl = m.Watchlist(name=body.name.strip(), position=pos)
    session.add(wl)
    session.commit()
    return _wl(session, wl)


@router.patch("/watchlists/{wid}")
def rename_watchlist(wid: int, body: WatchlistIn, session: Session = Depends(get_session)):
    wl = _get_wl(session, wid)
    wl.name = body.name.strip()
    session.commit()
    return _wl(session, wl)


@router.delete("/watchlists/{wid}", status_code=204)
def delete_watchlist(wid: int, session: Session = Depends(get_session)):
    session.delete(_get_wl(session, wid))
    session.commit()
    return Response(status_code=204)


@router.post("/watchlists/{wid}/items", status_code=201)
def add_item(wid: int, body: ItemIn, session: Session = Depends(get_session)):
    wl = _get_wl(session, wid)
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
def remove_item(wid: int, instrument_id: str, session: Session = Depends(get_session)):
    wl = _get_wl(session, wid)
    item = next((i for i in wl.items if i.instrument_id == instrument_id.upper()), None)
    if item is None:
        raise HTTPException(404, "Item not in watchlist")
    wl.items.remove(item)
    session.commit()
    session.refresh(wl)
    return _wl(session, wl)


@router.get("/workspace/comparisons")
def list_comparisons(session: Session = Depends(get_session)):
    rows = session.scalars(select(m.SavedComparison).order_by(m.SavedComparison.id.desc()))
    return {"items": [{"id": c.id, "name": c.name, "instrument_ids": c.instrument_ids, "range": c.range,
                       "created_at": c.created_at.isoformat() if c.created_at else None} for c in rows]}


@router.post("/workspace/comparisons", status_code=201)
def save_comparison(body: ComparisonIn, session: Session = Depends(get_session)):
    c = m.SavedComparison(name=body.name.strip(), instrument_ids=[i.upper() for i in body.instrument_ids],
                          range=body.range.upper())
    session.add(c)
    session.commit()
    return {"id": c.id, "name": c.name, "instrument_ids": c.instrument_ids, "range": c.range}


@router.delete("/workspace/comparisons/{cid}", status_code=204)
def delete_comparison(cid: int, session: Session = Depends(get_session)):
    c = session.get(m.SavedComparison, cid)
    if c is None:
        raise HTTPException(404, "Comparison not found")
    session.delete(c)
    session.commit()
    return Response(status_code=204)


def _note(n: m.ResearchNote) -> dict:
    return {"id": n.id, "title": n.title, "body": n.body, "instrument_id": n.instrument_id,
            "created_at": n.created_at.isoformat() if n.created_at else None,
            "updated_at": n.updated_at.isoformat() if n.updated_at else None}


@router.get("/workspace/notes")
def list_notes(session: Session = Depends(get_session)):
    rows = session.scalars(select(m.ResearchNote).order_by(m.ResearchNote.updated_at.desc(), m.ResearchNote.id.desc()))
    return {"items": [_note(n) for n in rows]}


@router.post("/workspace/notes", status_code=201)
def create_note(body: NoteIn, session: Session = Depends(get_session)):
    iid = body.instrument_id.upper() if body.instrument_id else None
    if iid and session.get(m.Instrument, iid) is None:
        raise HTTPException(404, f"Instrument {iid} not found")
    n = m.ResearchNote(title=body.title.strip(), body=body.body, instrument_id=iid)
    session.add(n)
    session.commit()
    return _note(n)


@router.put("/workspace/notes/{nid}")
def update_note(nid: int, body: NoteIn, session: Session = Depends(get_session)):
    n = session.get(m.ResearchNote, nid)
    if n is None:
        raise HTTPException(404, "Note not found")
    n.title, n.body = body.title.strip(), body.body
    n.instrument_id = body.instrument_id.upper() if body.instrument_id else None
    session.commit()
    session.refresh(n)
    return _note(n)


@router.delete("/workspace/notes/{nid}", status_code=204)
def delete_note(nid: int, session: Session = Depends(get_session)):
    n = session.get(m.ResearchNote, nid)
    if n is None:
        raise HTTPException(404, "Note not found")
    session.delete(n)
    session.commit()
    return Response(status_code=204)


@router.post("/demo/reset")
def reset_demo(session: Session = Depends(get_session)):
    """Restore starter watchlists, comparison and note (market data is untouched)."""
    seed_user_defaults(session)
    return {"status": "ok"}
