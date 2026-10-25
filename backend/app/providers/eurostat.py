"""Eurostat dissemination API (JSON-stat 2.0). Public, no API key.

Series used (all verified against the live API):
* ``prc_hicp_minr`` - HICP, ECOICOP v2, annual rate of change (``RCH_A``, ``TOTAL``). The older
  ``prc_hicp_manr`` dataset stopped in 2025 and must not be used for current data.
* ``namq_10_gdp``   - real GDP, % change on the same quarter of the previous year (``CLV_PCH_SM``),
  seasonally and calendar adjusted (``SCA``).
* ``une_rt_m``      - unemployment rate, ILO definition, seasonally adjusted, % of labour force.
* ``prc_hpi_q``     - house price index, all dwellings (``TOTAL``), 2015 = 100 (``I15_Q``), harmonised across
  the EU: Czechia and its neighbours plus the EU aggregate, stored as real-estate series ``<geo>``/``hpi``.

Eurostat data may be reused with acknowledgement of the source. Values are official statistics that
are revised; each ingestion stores the latest published vintage.
"""

from __future__ import annotations

from datetime import date

import httpx

from app.providers.base import (
    HttpProvider,
    IndicatorRecord,
    ObservationRecord,
    ProviderBundle,
    ProviderError,
    ReSeriesRecord,
    SourceInfo,
)

API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data"

EUROSTAT_SOURCE = SourceInfo(
    id="eurostat",
    name="Eurostat",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url="https://ec.europa.eu/eurostat",
    license_note="Eurostat, reused with acknowledgement. Official statistics; subject to revision.",
)

# indicator id -> (dataset, filters, indicator definition)
SERIES: dict[str, tuple[str, dict, IndicatorRecord]] = {
    "EA_HICP": ("prc_hicp_minr", {"geo": "EA", "unit": "RCH_A", "coicop18": "TOTAL"},
                IndicatorRecord("EA_HICP", "Euro area HICP inflation (YoY)", "EU", "inflation", "% YoY", "M",
                                "Harmonised index of consumer prices, all items, annual rate of change (Eurostat).")),
    "CZ_HICP": ("prc_hicp_minr", {"geo": "CZ", "unit": "RCH_A", "coicop18": "TOTAL"},
                IndicatorRecord("CZ_HICP", "Czech HICP inflation (YoY)", "CZ", "inflation", "% YoY", "M",
                                "Harmonised index of consumer prices for Czechia, all items, annual rate of change "
                                "(Eurostat). Differs from the national CPI published by the Czech Statistical "
                                "Office.")),
    "CZ_GDP": ("namq_10_gdp", {"geo": "CZ", "unit": "CLV_PCH_SM", "s_adj": "SCA", "na_item": "B1GQ"},
               IndicatorRecord("CZ_GDP", "Czech real GDP growth (YoY)", "CZ", "growth", "% YoY", "Q",
                               "Chain-linked volumes, % change on the same quarter a year earlier, seasonally and "
                               "calendar adjusted (Eurostat).")),
    "EA_GDP": ("namq_10_gdp", {"geo": "EA20", "unit": "CLV_PCH_SM", "s_adj": "SCA", "na_item": "B1GQ"},
               IndicatorRecord("EA_GDP", "Euro area real GDP growth (YoY)", "EU", "growth", "% YoY", "Q",
                               "Euro area (20 countries), chain-linked volumes, % change on the same quarter a year "
                               "earlier, seasonally and calendar adjusted (Eurostat).")),
    "CZ_UNRATE": ("une_rt_m", {"geo": "CZ", "unit": "PC_ACT", "s_adj": "SA", "age": "TOTAL", "sex": "T"},
                  IndicatorRecord("CZ_UNRATE", "Czech unemployment rate (ILO)", "CZ", "labour", "%", "M",
                                  "Unemployment rate, ILO definition, seasonally adjusted, % of the labour force "
                                  "(Eurostat, from the Labour Force Survey).")),
}

HPI_FILTERS = {"purchase": "TOTAL", "unit": "I15_Q"}
# Eurostat geo code -> stored region id (Czechia stays "CZ", the national series of the real-estate page)
HPI_GEOS = {"CZ": "CZ", "SK": "SK", "PL": "PL", "AT": "AT", "DE": "DE", "HU": "HU", "EU27_2020": "EU27"}


def parse_period(label: str) -> date:
    """'2026-09' -> 2026-09-01, '2026-Q2' -> 2026-04-01 (first day of the period)."""
    if "-Q" in label:
        y, q = label.split("-Q")
        return date(int(y), (int(q) - 1) * 3 + 1, 1)
    y, mth = label.split("-")[:2]
    return date(int(y), int(mth), 1)


def parse_jsonstat(payload: dict) -> list[tuple[date, float]]:
    """Single-series JSON-stat response -> [(period, value)]. Missing cells are omitted, never zero."""
    try:
        dims = payload["id"]
        sizes = payload["size"]
        times = payload["dimension"]["time"]["category"]["index"]
    except (KeyError, TypeError) as exc:
        raise ProviderError(f"Eurostat: malformed JSON-stat response ({exc})") from exc
    if any(n != 1 for d, n in zip(dims, sizes, strict=False) if d != "time"):
        raise ProviderError("Eurostat: query matched more than one series")
    values = payload.get("value") or {}
    by_pos = {pos: label for label, pos in times.items()}
    out = [(parse_period(by_pos[int(k)]), float(v)) for k, v in values.items() if v is not None and int(k) in by_pos]
    if not out:
        raise ProviderError("Eurostat: series has no observations")
    return sorted(out)


class EurostatProvider(HttpProvider):
    source = EUROSTAT_SOURCE
    covers_indicators = tuple(SERIES)

    def __init__(self, since: str, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.since = since  # e.g. "2019-01" / "2019-Q1" accepted by sinceTimePeriod

    def fetch(self) -> ProviderBundle:
        indicators, obs = [], []
        for iid, (dataset, filters, ind) in SERIES.items():
            since = self.since if dataset != "namq_10_gdp" else f"{self.since[:4]}-Q1"
            rows = parse_jsonstat(self.get(f"{API}/{dataset}", {**filters, "sinceTimePeriod": since}).json())
            indicators.append(ind)
            obs += [ObservationRecord(iid, d, round(v, 2)) for d, v in rows]
        hpi = []
        for geo, rid in HPI_GEOS.items():
            rows = parse_jsonstat(self.get(f"{API}/prc_hpi_q", {**HPI_FILTERS, "geo": geo,
                                                                "sinceTimePeriod": "2015-Q1"}).json())
            hpi += [ReSeriesRecord(rid, "hpi", d, round(v, 1)) for d, v in rows]
        return ProviderBundle(indicators=indicators, observations=obs, re_series=hpi)
