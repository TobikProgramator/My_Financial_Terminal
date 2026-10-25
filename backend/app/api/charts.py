"""Chart layouts: the user's drawings and annotations on an instrument chart.

One layout per (user, instrument); guests share user_id NULL like the rest of the workspace.
Saves replace the whole layout and carry the revision they were based on, so a stale tab gets a
409 instead of silently overwriting newer work.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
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
    interval: Literal["D", "W", "M"] = "D"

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


def _find(session: Session, iid: str, user: m.User | None) -> m.ChartLayout | None:
    owner = m.ChartLayout.user_id == user.id if user else m.ChartLayout.user_id.is_(None)
    return session.scalars(select(m.ChartLayout).where(owner, m.ChartLayout.instrument_id == iid)).first()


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
):
    iid = _instrument(session, instrument_id)
    return _out(iid, _find(session, iid, user))


@router.put("/workspace/charts/{instrument_id}")
def save_layout(
    instrument_id: str,
    body: LayoutIn,
    session: Session = Depends(get_session),
    user: m.User | None = Depends(auth.get_current_user_optional),
):
    iid = _instrument(session, instrument_id)
    row = _find(session, iid, user)
    current = row.revision if row else 0
    if body.base_revision != current:
        raise HTTPException(409, "These drawings were changed elsewhere since this chart was opened.")
    if row is None:
        row = m.ChartLayout(user_id=user.id if user else None, instrument_id=iid, revision=0)
        session.add(row)
    row.drawings = [d.model_dump() for d in body.drawings]
    row.settings = body.settings.model_dump()
    row.revision = current + 1
    session.commit()
    session.refresh(row)
    return _out(iid, row)
