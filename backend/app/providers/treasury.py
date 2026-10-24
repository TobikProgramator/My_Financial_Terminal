"""US Department of the Treasury - daily par yield curve rates (CSV). Public, no API key.

Rates are end-of-day "par yield curve" values (percent, bond-equivalent basis) published on business
days after the close. US government works are in the public domain; attribution is still given.
"""

from __future__ import annotations

import csv
import io
from datetime import datetime

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

URL = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/{year}/all"

TREASURY_SOURCE = SourceInfo(
    id="ust",
    name="US Treasury - daily par yield curve",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics",
    license_note="US government data (public domain). End-of-day par yields, not tradable quotes.",
)

COLUMNS = {"US10Y": "10 Yr", "US2Y": "2 Yr"}


def parse_csv(text: str) -> list[BarRecord]:
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames or "Date" not in reader.fieldnames:
        raise ProviderError("US Treasury: unexpected CSV header")
    bars = []
    for r in reader:
        d = datetime.strptime(r["Date"], "%m/%d/%Y").date()
        for inst, col in COLUMNS.items():
            v = (r.get(col) or "").strip()
            if v and v.upper() != "N/A":  # missing tenor on a date stays missing
                bars.append(BarRecord(inst, d, float(v)))
    return bars


class TreasuryProvider(HttpProvider):
    source = TREASURY_SOURCE
    covers_instruments = tuple(COLUMNS)

    def __init__(self, years: list[int], timeout: float = 15.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.years = years

    def fetch(self) -> ProviderBundle:
        bars: list[BarRecord] = []
        for y in self.years:
            bars += parse_csv(self.get(URL.format(year=y), {"type": "daily_treasury_yield_curve",
                                                           "field_tdr_date_value": str(y), "_format": "csv"}).text)
        if not bars:
            raise ProviderError("US Treasury returned no usable rows")
        return ProviderBundle(bars=bars)
