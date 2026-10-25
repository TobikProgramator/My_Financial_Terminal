"""European Central Bank Data Portal adapter (SDMX REST, CSV). Public, no API key.

* EXR - euro foreign exchange reference rates, published around 16:00 CET on TARGET business days.
  EUR/USD is the official reference rate. USD/JPY is a *derived cross* (JPY per EUR ÷ USD per EUR),
  computed only on dates where both reference rates exist; the instrument profile says so.
* FM  - the ECB deposit facility rate (daily series). It is stored, like other policy rates, as a step
  series at the dates the rate changed.
* MIR - Czech bank interest rate on new loans to households for house purchase (annualised agreed rate,
  all rate fixations, CZK, monthly). Compiled by the Czech National Bank (source agency ``CZ2``) and
  redistributed by the ECB, so it needs no ARAD key; the series is the CNB's own MFI statistic.

The ECB permits reuse of its statistics with source attribution (see the ECB's copyright and data
reuse notice). Reference rates are end-of-day information, not tradable quotes.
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

API = "https://data-api.ecb.europa.eu/service/data"

ECB_SOURCE = SourceInfo(
    id="ecb",
    name="European Central Bank - Data Portal",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://data.ecb.europa.eu/",
    license_note="ECB statistics, reused with attribution. Reference rates are for information only.",
)

CZ_MORTGAGE_KEY = "MIR/M.CZ.B.A2C.A.R.A.2250.CZK.N"
CZ_MORTGAGE = IndicatorRecord(
    "CZ_MORTGAGE", "Czech new mortgage rate", "CZ", "housing", "%", "M",
    "Average annualised agreed rate on new bank loans to households for house purchase, all initial rate "
    "fixations, CZK (CNB MFI interest-rate statistics, via the ECB Data Portal). New business in the month, "
    "not the rate on outstanding mortgages.")


def parse_csv(text: str) -> list[tuple[date, float]]:
    """SDMX csvdata -> [(date, value)], skipping missing observations (never treated as zero)."""
    rows = []
    for r in csv.DictReader(io.StringIO(text)):
        v = (r.get("OBS_VALUE") or "").strip()
        if not v or v.upper() == "NAN":
            continue
        t = r["TIME_PERIOD"]  # daily "2026-10-23" or monthly "2026-08" (stored as the first of the month)
        rows.append((date.fromisoformat(t[:10] if len(t) >= 10 else f"{t[:7]}-01"), float(v)))
    if not rows:
        raise ProviderError("ECB: response contained no observations")
    return sorted(rows)


def step_changes(rows: list[tuple[date, float]]) -> list[tuple[date, float]]:
    """Compress a daily policy-rate series to the dates on which the rate changed."""
    out: list[tuple[date, float]] = []
    for d, v in rows:
        if not out or abs(out[-1][1] - v) > 1e-9:
            out.append((d, v))
    return out


class ECBProvider(HttpProvider):
    source = ECB_SOURCE
    covers_instruments = ("EURUSD", "USDJPY")
    covers_indicators = ("ECB_DFR", "CZ_MORTGAGE")
    min_interval_seconds = 1.0

    def __init__(self, start: date, timeout: float = 15.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.start = start

    def _series(self, key: str) -> list[tuple[date, float]]:
        return parse_csv(self.get(f"{API}/{key}", {"startPeriod": self.start.isoformat(), "format": "csvdata"}).text)

    def fetch(self) -> ProviderBundle:
        usd = dict(self._series("EXR/D.USD.EUR.SP00.A"))  # USD per 1 EUR
        jpy = dict(self._series("EXR/D.JPY.EUR.SP00.A"))  # JPY per 1 EUR
        bars = [BarRecord("EURUSD", d, round(v, 5)) for d, v in sorted(usd.items())]
        bars += [BarRecord("USDJPY", d, round(jpy[d] / usd[d], 4)) for d in sorted(usd) if d in jpy and usd[d] > 0]
        dfr = step_changes(self._series("FM/D.U2.EUR.4F.KR.DFR.LEV"))
        obs = [ObservationRecord("ECB_DFR", d, v, released_at=d) for d, v in dfr]
        mortgage = parse_csv(self.get(f"{API}/{CZ_MORTGAGE_KEY}", {"startPeriod": f"{self.start.year - 5}-01",
                                                                  "format": "csvdata"}).text)
        obs += [ObservationRecord("CZ_MORTGAGE", d, v) for d, v in mortgage]
        return ProviderBundle(bars=bars, indicators=[CZ_MORTGAGE], observations=obs)
