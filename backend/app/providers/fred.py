"""FRED (Federal Reserve Bank of St. Louis) graph CSV downloads. Public, no API key.

``https://fred.stlouisfed.org/graph/fredgraph.csv?id=<SERIES>`` serves the same observations as the FRED
API without a key (verified against the live service). It stalls requests from User-Agents it does not
recognise, so this adapter leads its User-Agent with the HTTP library's own token.

Series are grouped by licence:

* **US government data (public domain)** - BLS consumer prices, unemployment and payrolls, BEA GDP, the
  Federal Reserve's target range, and EIA spot energy prices. Enabled by default.
* **Third-party index levels** - S&P 500 and Dow Jones Industrial Average (S&P Dow Jones Indices) and the
  Nasdaq-100 (Nasdaq). FRED republishes them, but the owners keep copyright and restrict redistribution.
  They are behind ``ENABLE_LICENSED_INDICES`` (off by default): fine for a personal, local copy, but get a
  licence before showing them to other people. FRED's S&P 500 history covers ten years.

Missing observations (FRED writes ``.``) are skipped, never stored as zero.
"""

from __future__ import annotations

import csv
import io
from datetime import date

import httpx

from app.providers.base import (
    BarRecord,
    HttpProvider,
    IndicatorRecord,
    ObservationRecord,
    ProviderBundle,
    ProviderError,
    SourceInfo,
)

URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"

FRED_SOURCE = SourceInfo(
    id="fred",
    name="FRED - Federal Reserve Bank of St. Louis",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url="https://fred.stlouisfed.org/",
    license_note="US government statistics (BLS, BEA, Federal Reserve, EIA) via FRED; public domain. "
                 "Source: FRED, Federal Reserve Bank of St. Louis.",
)

FRED_MARKETS_SOURCE = SourceInfo(
    id="fred_markets",
    name="FRED - EIA spot energy prices",
    kind="official",
    is_demo=False,
    freshness="delayed",
    url="https://fred.stlouisfed.org/",
    license_note="US Energy Information Administration spot prices via FRED (public domain). Published with "
                 "a delay of several days; daily closes only.",
)

FRED_INDICES_SOURCE = SourceInfo(
    id="fred_indices",
    name="FRED - index levels (third-party copyright)",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://fred.stlouisfed.org/",
    license_note="S&P 500 and DJIA (S&P Dow Jones Indices), Nasdaq-100 (Nasdaq) via FRED. "
                 "Copyrighted by their owners: personal use only, no redistribution without a licence. "
                 "Daily closes only; S&P 500 history limited to ten years.",
)

# indicator id -> (FRED series, transform, definition)
MACRO: dict[str, tuple[str, str, IndicatorRecord]] = {
    "US_CPI": ("CPIAUCNS", "yoy", IndicatorRecord(
        "US_CPI", "US CPI inflation (YoY)", "US", "inflation", "% YoY", "M",
        "CPI for all urban consumers, all items, not seasonally adjusted (BLS); % change on the same month a "
        "year earlier, computed here from the index.")),
    "US_UNRATE": ("UNRATE", "level", IndicatorRecord(
        "US_UNRATE", "US unemployment rate", "US", "labour", "%", "M",
        "Civilian unemployment rate, seasonally adjusted (BLS).")),
    "US_NFP": ("PAYEMS", "diff", IndicatorRecord(
        "US_NFP", "US nonfarm payrolls (monthly change)", "US", "labour", "k jobs", "M",
        "Change in total nonfarm payroll employment, thousands, seasonally adjusted (BLS); computed here from "
        "the level series.")),
    "US_GDP": ("A191RL1Q225SBEA", "level", IndicatorRecord(
        "US_GDP", "US real GDP growth (QoQ annualised)", "US", "growth", "% QoQ saar", "Q",
        "Real GDP, percent change from the preceding quarter, seasonally adjusted annual rate (BEA).")),
    "FED_FUNDS": ("DFEDTARU", "steps", IndicatorRecord(
        "FED_FUNDS", "Fed funds target rate (upper bound)", "US", "policy", "%", "D",
        "Upper limit of the FOMC's federal funds target range (Federal Reserve), stored at the dates it "
        "changed.")),
}
ENERGY = {"BRENT": "DCOILBRENTEU", "WTI": "DCOILWTICO", "NG": "DHHNGSP"}
# What the EIA series actually measure (spot prices, not the futures contracts the catalogue describes)
ENERGY_META = {
    "BRENT": ({"benchmark": "Europe Brent spot price FOB (EIA)", "unit": "USD / bbl"},
              "Europe Brent crude oil spot price, free on board, US dollars per barrel (US EIA via FRED)."),
    "WTI": ({"benchmark": "Cushing, OK WTI spot price FOB (EIA)", "unit": "USD / bbl"},
            "West Texas Intermediate crude oil spot price at Cushing, Oklahoma, US dollars per barrel "
            "(US EIA via FRED)."),
    "NG": ({"benchmark": "Henry Hub natural gas spot price (EIA)", "unit": "USD / MMBtu"},
           "Henry Hub natural gas spot price, US dollars per million British thermal units (US EIA via FRED)."),
}
INDICES = {"SPX": "SP500", "DJI": "DJIA", "NDX": "NASDAQ100"}  # Nikkei 225 comes from Nikkei directly


def parse_csv(text: str, series_id: str) -> list[tuple[date, float]]:
    reader = csv.reader(io.StringIO(text))
    header = next(reader, None)
    if not header or len(header) < 2 or header[1].strip() != series_id:
        raise ProviderError(f"FRED: unexpected response for {series_id}")
    rows = []
    for r in reader:
        if len(r) < 2 or r[1].strip() in ("", "."):
            continue  # FRED marks missing observations with "."
        rows.append((date.fromisoformat(r[0]), float(r[1])))
    if not rows:
        raise ProviderError(f"FRED: no observations for {series_id}")
    return rows


def transform(rows: list[tuple[date, float]], how: str) -> list[tuple[date, float]]:
    if how == "level":
        return rows
    if how == "diff":
        return [(d, v - rows[i - 1][1]) for i, (d, v) in enumerate(rows) if i > 0]
    if how == "yoy":  # monthly index -> % change on the same month a year earlier
        by = dict(rows)
        out = []
        for d, v in rows:
            prev = by.get(date(d.year - 1, d.month, 1))
            if prev:
                out.append((d, (v / prev - 1) * 100))
        return out
    if how == "steps":
        out = []
        for d, v in rows:
            if not out or abs(out[-1][1] - v) > 1e-9:
                out.append((d, v))
        return out
    raise ValueError(how)


class _FredBase(HttpProvider):
    min_interval_seconds = 1.0
    user_agent = f"python-httpx/{httpx.__version__} (ts-financial-intelligence)"

    def __init__(self, start: date, timeout: float = 30.0, client: httpx.Client | None = None):
        super().__init__(max(timeout, 30.0), client)
        self.start = start

    def series(self, series_id: str, start: date | None = None) -> list[tuple[date, float]]:
        text = self.get(URL, {"id": series_id, "cosd": (start or self.start).isoformat()}).text
        return parse_csv(text, series_id)


class FredMacroProvider(_FredBase):
    source = FRED_SOURCE
    covers_indicators = tuple(MACRO)

    def fetch(self) -> ProviderBundle:
        indicators, obs = [], []
        for iid, (sid, how, ind) in MACRO.items():
            # one extra year so a year-on-year rate exists from the first requested month
            rows = transform(self.series(sid, date(self.start.year - 1, 1, 1)), how)
            rows = [(d, v) for d, v in rows if d >= self.start or how == "steps"]
            indicators.append(ind)
            # BLS publishes CPI inflation to one decimal; payroll changes are whole thousands
            digits = 0 if how == "diff" else 1 if how == "yoy" else 3
            obs += [ObservationRecord(iid, d, round(v, digits), released_at=d if how == "steps" else None)
                    for d, v in rows]
        return ProviderBundle(indicators=indicators, observations=obs)


class FredEnergyProvider(_FredBase):
    source = FRED_MARKETS_SOURCE
    covers_instruments = tuple(ENERGY)

    def fetch(self) -> ProviderBundle:
        bars = []
        for inst, sid in ENERGY.items():
            bars += [BarRecord(inst, d, v) for d, v in self.series(sid) if v > 0]  # negative/zero WTI prints dropped
        return ProviderBundle(bars=bars, profile_updates={i: p for i, (p, _) in ENERGY_META.items()},
                              description_updates={i: d for i, (_, d) in ENERGY_META.items()})


class FredIndicesProvider(_FredBase):
    source = FRED_INDICES_SOURCE
    covers_instruments = tuple(INDICES)

    def fetch(self) -> ProviderBundle:
        bars = []
        for inst, sid in INDICES.items():
            bars += [BarRecord(inst, d, v) for d, v in self.series(sid)]
        return ProviderBundle(bars=bars)
