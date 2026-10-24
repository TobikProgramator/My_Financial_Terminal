"""In-process cache of price series.

Analytics read whole histories many times per request (dashboard, explorer, comparison). Loading
them once per *data version* (the latest ingestion run id) keeps responses fast without risking
stale numbers after a re-ingest.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from datetime import date

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models as m


@dataclass
class Series:
    instrument_id: str
    dates: list[date]
    close: np.ndarray
    open: np.ndarray
    high: np.ndarray
    low: np.ndarray
    volume: np.ndarray
    source_id: str

    @property
    def last_date(self) -> date | None:
        return self.dates[-1] if self.dates else None


class SeriesCache:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._version: int | None = None
        self._series: dict[str, Series] = {}

    def _current_version(self, session: Session) -> int:
        return session.scalar(select(func.max(m.IngestionRun.id))) or 0

    def get_all(self, session: Session) -> dict[str, Series]:
        version = self._current_version(session)
        with self._lock:
            if version != self._version:
                self._series = self._load(session)
                self._version = version
            return self._series

    def get(self, session: Session, instrument_id: str) -> Series | None:
        return self.get_all(session).get(instrument_id)

    def invalidate(self) -> None:
        with self._lock:
            self._version = None

    @staticmethod
    def _load(session: Session) -> dict[str, Series]:
        rows = session.execute(
            select(m.PriceBar.instrument_id, m.PriceBar.date, m.PriceBar.open, m.PriceBar.high,
                   m.PriceBar.low, m.PriceBar.close, m.PriceBar.volume, m.PriceBar.source_id)
            .order_by(m.PriceBar.instrument_id, m.PriceBar.date)
        ).all()
        grouped: dict[str, list] = {}
        for r in rows:
            grouped.setdefault(r[0], []).append(r)
        out: dict[str, Series] = {}
        nan = float("nan")
        for iid, rs in grouped.items():
            out[iid] = Series(
                instrument_id=iid,
                dates=[r[1] for r in rs],
                open=np.array([nan if r[2] is None else r[2] for r in rs], dtype=float),
                high=np.array([nan if r[3] is None else r[3] for r in rs], dtype=float),
                low=np.array([nan if r[4] is None else r[4] for r in rs], dtype=float),
                close=np.array([r[5] for r in rs], dtype=float),
                volume=np.array([nan if r[6] is None else r[6] for r in rs], dtype=float),
                source_id=rs[-1][7],
            )
        return out


cache = SeriesCache()
