"""Which real source is supposed to supply each series, and whether it is actually doing so.

A series that a configured real provider covers but that is still backed by simulated data (because
the provider failed, or has not run yet) must say so: simulated data never silently stands in for a
real source. Coverage is declared on the provider classes, so there is one source of truth.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings, get_settings
from app.providers.base import Provider
from app.providers.cnb import CNBFxProvider
from app.providers.coingecko import CoinGeckoProvider
from app.providers.ecb import ECBProvider
from app.providers.eurostat import EurostatProvider
from app.providers.treasury import TreasuryProvider

PROVIDER_CLASSES: list[tuple[type[Provider], str]] = [
    (CNBFxProvider, "enable_cnb_fx"),
    (ECBProvider, "enable_ecb"),
    (TreasuryProvider, "enable_treasury"),
    (CoinGeckoProvider, "enable_coingecko"),
    (EurostatProvider, "enable_eurostat"),
]


def catalogue(settings: Settings | None = None) -> list[dict]:
    settings = settings or get_settings()
    return [{"source_id": cls.source.id, "name": cls.source.name, "enabled": bool(getattr(settings, flag)),
             "setting": flag.upper(), "instruments": list(cls.covers_instruments),
             "indicators": list(cls.covers_indicators)} for cls, flag in PROVIDER_CLASSES]


def real_source_status(session: Session, kind: str, series_id: str, current_source_id: str | None,
                       settings: Settings | None = None) -> dict | None:
    """For a series still on simulated data, describe the real source that should be supplying it.

    Returns None when no enabled real provider covers the series, or when it is already real.
    """
    current = session.get(m.DataSource, current_source_id) if current_source_id else None
    if current is not None and not current.is_demo:
        return None
    for entry in catalogue(settings):
        ids = entry["instruments"] if kind == "instrument" else entry["indicators"]
        if not entry["enabled"] or series_id not in ids:
            continue
        src = session.get(m.DataSource, entry["source_id"])
        if src is not None and src.last_error:
            return {"source_id": entry["source_id"], "source_name": entry["name"], "status": "failed",
                    "error": src.last_error}
        return {"source_id": entry["source_id"], "source_name": entry["name"], "status": "pending", "error": None}
    return None
