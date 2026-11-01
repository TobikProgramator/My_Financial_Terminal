"""Chart layouts: the user's drawings and annotations on an instrument chart.

One layout per (owner, instrument). The owner is the signed-in user, or for guests a random id kept
in a cookie, so anonymous visitors never see each other's drawings. Saves replace the whole layout
and carry the revision they were based on, so a stale tab gets a 409 instead of silently
overwriting newer work; the check is part of the UPDATE itself, so concurrent saves cannot both win.
"""

import hashlib
import hmac
import re
import uuid
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.config import get_settings
from app.db import get_session
from app.services import auth

router = APIRouter(tags=["workspace"])

DrawingType = Literal[
    "trend", "ray", "extended", "hline", "vline", "channel",
    "rect", "ellipse", "brush",
    "text", "callout", "arrow", "emoji",
    "price_range", "date_range", "date_price_range",
]

# how many anchors each drawing type is defined by (brush: a freehand stroke)
POINTS: dict[str, tuple[int, int]] = {
    "hline": (1, 1), "vline": (1, 1), "text": (1, 1), "emoji": (1, 1),
    "channel": (3, 3), "brush": (2, 2000),
}
MAX_DRAWINGS = 400
GUEST_COOKIE = "tsfi_guest"
GUEST_MAX_AGE = 365 * 86400
_UUID = re.compile(r"^[0-9a-f]{32}$")
CONFLICT = "These drawings were changed elsewhere since this chart was opened."


class Anchor(BaseModel):
    model_config = ConfigDict(extra="forbid")
    t: float = Field(ge=-2_208_988_800, le=4_102_444_800)  # 1900..2100, unix seconds
    p: float = Field(allow_inf_nan=False)


class Style(BaseModel):
    model_config = ConfigDict(extra="forbid")
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    width: int = Field(ge=1, le=4)
    dash: Literal["solid", "dashed", "dotted"] = "solid"
    fill: float = Field(ge=0, le=1)
    font_size: int = Field(ge=10, le=32)


class Drawing(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    type: DrawingType
    points: list[Anchor] = Field(min_length=1, max_length=2000)
    style: Style
    text: str = Field(default="", max_length=500)
    emoji: str = Field(default="", max_length=16)
    visible: bool = True
    locked: bool = False

    @model_validator(mode="before")
    @classmethod
    def _drop_legacy(cls, data):
        # drawings saved before the per-interval field was removed still carry it
        if isinstance(data, dict) and "interval" in data:
            data = {k: v for k, v in data.items() if k != "interval"}
        return data

    @model_validator(mode="after")
    def _shape(self):
        lo, hi = POINTS.get(self.type, (2, 2))
        if not lo <= len(self.points) <= hi:
            raise ValueError(f"{self.type} needs {lo}-{hi} anchor points, got {len(self.points)}")
        if self.type == "emoji" and not self.emoji:
            raise ValueError("emoji marker without an emoji")
        return self


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    drawings_hidden: bool = False


class LayoutIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    drawings: list[Drawing] = Field(max_length=MAX_DRAWINGS)
    settings: Settings = Settings()
    base_revision: int = Field(ge=0)

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [d.id for d in self.drawings]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate drawing ids")
        return self


def _sign(guest: str) -> str:
    key = get_settings().session_secret_key.encode()
    return f"{guest}.{hmac.new(key, guest.encode(), hashlib.sha256).hexdigest()}"


def _guest_id(raw: str | None) -> str | None:
    """Return the guest id from a signed cookie, or None if missing/forged."""
    if not raw or "." not in raw:
        return None
    guest, _, _sig = raw.partition(".")
    if not _UUID.match(guest) or not hmac.compare_digest(raw, _sign(guest)):
        return None
    return guest


def _owner(user: m.User | None, guest: str | None):
    """(column filter, column values) identifying whose layout this is."""
    if user:
        return m.ChartLayout.user_id == user.id, {"user_id": user.id}
    return m.ChartLayout.guest_id == guest, {"guest_id": guest}


def _find(session: Session, iid: str, user: m.User | None, guest: str | None) -> m.ChartLayout | None:
    if user is None and guest is None:
        return None
    where, _ = _owner(user, guest)
    return session.scalars(select(m.ChartLayout).where(where, m.ChartLayout.instrument_id == iid)).first()


def _out(iid: str, row: m.ChartLayout | None) -> dict:
    if row is None:
        return {"instrument_id": iid, "drawings": [], "settings": Settings().model_dump(), "revision": 0,
                "updated_at": None}
    return {
        "instrument_id": iid,
        "drawings": row.drawings or [],
        "settings": {**Settings().model_dump(), **(row.settings or {})},
        "revision": row.revision,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _instrument(session: Session, instrument_id: str) -> str:
    iid = instrument_id.upper()
    if session.get(m.Instrument, iid) is None:
        raise HTTPException(404, f"Instrument {iid} not found")
    return iid


@router.get("/workspace/charts/{instrument_id}")
def get_layout(
    instrument_id: str,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
    guest: str | None = Cookie(default=None, alias=GUEST_COOKIE),
):
    iid = _instrument(session, instrument_id)
    return _out(iid, _find(session, iid, user, _guest_id(guest)))


@router.put("/workspace/charts/{instrument_id}")
def save_layout(
    instrument_id: str,
    body: LayoutIn,
    response: Response,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
    guest_cookie: str | None = Cookie(default=None, alias=GUEST_COOKIE),
):
    iid = _instrument(session, instrument_id)
    guest = None
    if user is None:
        guest = _guest_id(guest_cookie)
        if guest is None:
            guest = uuid.uuid4().hex
            response.set_cookie(GUEST_COOKIE, _sign(guest), max_age=GUEST_MAX_AGE, httponly=True, samesite="lax",
                                path="/")
    where, owner_cols = _owner(user, guest)
    drawings = [d.model_dump() for d in body.drawings]
    settings = body.settings.model_dump()

    if body.base_revision == 0:
        # first save: the unique (owner, instrument) constraint decides a race between two tabs
        row = _find(session, iid, user, guest)
        if row is None:
            session.add(m.ChartLayout(
                instrument_id=iid, drawings=drawings, settings=settings, revision=1, **owner_cols))
            try:
                session.commit()
            except IntegrityError:
                session.rollback()
                raise HTTPException(409, CONFLICT) from None
            return _out(iid, _find(session, iid, user, guest))

    # compare-and-swap: only the save that matches the stored revision updates the row
    res = session.execute(
        update(m.ChartLayout)
        .where(where, m.ChartLayout.instrument_id == iid, m.ChartLayout.revision == body.base_revision)
        .values(drawings=drawings, settings=settings, revision=body.base_revision + 1)
    )
    if res.rowcount != 1:
        session.rollback()
        raise HTTPException(409, CONFLICT)
    session.commit()
    session.expire_all()
    return _out(iid, _find(session, iid, user, guest))
