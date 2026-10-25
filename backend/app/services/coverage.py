"""Which real source is supposed to supply each series, and whether it is actually doing so.

A series that a configured real provider covers but that is still backed by simulated data (because
the provider failed, or has not run yet) must say so: simulated data never silently stands in for a
real source. Coverage is declared on the provider classes, so there is one source of truth.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings, get_settings
from app.providers.alphavantage import AlphaVantageProvider
from app.providers.arad import ARADProvider
from app.providers.base import Provider
from app.providers.bundesbank import BundesbankProvider
from app.providers.cnb import CNBFxProvider, CNBRatesProvider
from app.providers.coingecko import CoinGeckoProvider
from app.providers.czso import CZSOHousingProvider, CZSOProvider
from app.providers.ecb import ECBProvider
from app.providers.eurostat import EurostatProvider
from app.providers.finnhub import FinnhubNewsProvider
from app.providers.fred import FredEnergyProvider, FredIndicesProvider, FredMacroProvider
from app.providers.indices import NikkeiProvider, StoxxProvider
from app.providers.press import (
    CZSOReleaseProvider,
    EURegulatorReleaseProvider,
    PressReleaseProvider,
    SECReleaseProvider,
)
from app.providers.pse import PSEProvider
from app.providers.sec import SECFundamentalsProvider
from app.providers.treasury import TreasuryProvider
from app.providers.twelvedata import TwelveDataProvider

PROVIDER_CLASSES: list[tuple[type[Provider], str]] = [
    (CNBFxProvider, "enable_cnb_fx"),
    (ECBProvider, "enable_ecb"),
    (TreasuryProvider, "enable_treasury"),
    (CoinGeckoProvider, "enable_coingecko"),
    (EurostatProvider, "enable_eurostat"),
    (FredMacroProvider, "enable_fred"),
    (FredEnergyProvider, "enable_fred"),
    (FredIndicesProvider, "enable_licensed_indices"),
    (StoxxProvider, "enable_licensed_indices"),
    (NikkeiProvider, "enable_licensed_indices"),
    (PSEProvider, "enable_pse"),
    (CNBRatesProvider, "enable_cnb_rates"),
    (BundesbankProvider, "enable_bundesbank"),
    (CZSOProvider, "enable_czso"),
    (CZSOHousingProvider, "enable_czso"),
    (PressReleaseProvider, "enable_press"),
    (CZSOReleaseProvider, "enable_press"),
    (EURegulatorReleaseProvider, "enable_press"),
    (SECReleaseProvider, "enable_press"),
    (FinnhubNewsProvider, "finnhub_api_key"),
    (TwelveDataProvider, "twelve_data_api_key"),
    (SECFundamentalsProvider, "enable_sec"),
    (AlphaVantageProvider, "alpha_vantage_api_key"),
    (ARADProvider, "cnb_arad_api_key"),
]


def _enabled(settings: Settings, cls: type[Provider], flag: str) -> bool:
    if cls is AlphaVantageProvider and settings.twelve_data_api_key:
        return False  # price fallback only; unused while Twelve Data supplies stock prices
    return bool(getattr(settings, flag))


def catalogue(settings: Settings | None = None) -> list[dict]:
    settings = settings or get_settings()
    return [{"source_id": cls.source.id, "name": cls.source.name, "enabled": _enabled(settings, cls, flag),
             "setting": flag.upper(), "needs_key": flag.endswith("_api_key"),
             "instruments": list(cls.covers_instruments), "indicators": list(cls.covers_indicators)}
            for cls, flag in PROVIDER_CLASSES]


def real_source_status(session: Session, kind: str, series_id: str, current_source_id: str | None,
                       settings: Settings | None = None) -> dict | None:
    """For a series still on simulated data, describe the real source that should be supplying it.

    Returns None when no enabled real provider covers the series, or when it is already real.
    """
    current = session.get(m.DataSource, current_source_id) if current_source_id else None
    if current is not None and not current.is_demo and current.kind != "reference":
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
