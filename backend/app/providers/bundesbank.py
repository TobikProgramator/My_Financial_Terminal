"""Deutsche Bundesbank statistics API (SDMX REST, CSV). Public, no API key.

Series ``BBSIS/D.I.ZST.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A``: the yield on listed Federal securities
at a residual maturity of exactly 10 years, estimated daily from the term structure (Svensson method).
It tracks, but is not identical to, the quoted yield of the current 10-year benchmark Bund. Bundesbank
statistics may be reused with source attribution.
"""

from __future__ import annotations

import csv
import io
from datetime import date

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

URL = "https://api.statistiken.bundesbank.de/rest/data/BBSIS/D.I.ZST.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A"

BUNDESBANK_SOURCE = SourceInfo(
    id="bundesbank",
    name="Deutsche Bundesbank - term structure",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://www.bundesbank.de/en/statistics/money-and-capital-markets/interest-rates-and-yields",
    license_note="Deutsche Bundesbank, reused with attribution. 10-year yield on listed Federal securities "
                 "estimated from the term structure (Svensson); close to, not identical with, the benchmark Bund.",
)


def parse_csv(text: str) -> list[tuple[date, float]]:
    rows = []
    for r in csv.reader(io.StringIO(text.lstrip("\ufeff"))):
        if len(r) >= 2 and len(r[0]) == 10 and r[0][4] == "-" and r[1].strip() not in ("", "."):
            rows.append((date.fromisoformat(r[0]), float(r[1])))
    if not rows:
        raise ProviderError("Bundesbank: no observations in response")
    return rows


class BundesbankProvider(HttpProvider):
    source = BUNDESBANK_SOURCE
    covers_instruments = ("DE10Y",)

    def __init__(self, start: date, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.start = start

    def fetch(self) -> ProviderBundle:
        rows = parse_csv(self.get(URL, {"format": "csv", "lang": "en", "startPeriod": self.start.isoformat()}).text)
        return ProviderBundle(
            bars=[BarRecord("DE10Y", d, v) for d, v in rows],
            description_updates={"DE10Y": "Yield on German Federal securities at a residual maturity of 10 years, "
                                          "estimated daily by the Deutsche Bundesbank from the term structure "
                                          "(Svensson method). Tracks, but is not identical to, the benchmark Bund."})
