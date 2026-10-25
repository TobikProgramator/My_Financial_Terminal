"""Official index-provider downloads: STOXX (Euro Stoxx 50, DAX) and Nikkei (Nikkei 225). No API key.

Both publishers allow downloading their published index values but keep copyright, and redistribution
needs a licence. They are therefore behind ``ENABLE_LICENSED_INDICES`` together with the FRED index
series: suitable for a personal, local installation; get a licence before showing them to others.

* STOXX ``h_3m<symbol>.txt``: the last three months of daily closes (``Date;Symbol;Indexvalue;``). The
  adapter merges, so history accumulates from the first run onwards.
* Nikkei ``nikkei_stock_average_daily_en.csv``: daily close/open/high/low since 2023.
"""

from __future__ import annotations

import csv
import io
from datetime import date, datetime

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

STOXX_URL = "https://www.stoxx.com/document/Indices/Current/HistoricalData/h_3m{code}.txt"
STOXX = {"SX5E": "sx5e", "DAX": "dax"}
NIKKEI_URL = "https://indexes.nikkei.co.jp/nkave/historical/nikkei_stock_average_daily_en.csv"

STOXX_SOURCE = SourceInfo(
    id="stoxx",
    name="STOXX - index values",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://www.stoxx.com/",
    license_note="Euro Stoxx 50 and DAX daily closes published by STOXX Ltd. (Qontigo). Copyrighted: personal use "
                 "only; redistribution requires a STOXX licence. Rolling three-month files; history accumulates.",
)
NIKKEI_SOURCE = SourceInfo(
    id="nikkei",
    name="Nikkei Inc. - Nikkei 225",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://indexes.nikkei.co.jp/en/nkave",
    license_note="Nikkei Stock Average daily values published by Nikkei Inc. Copyrighted: personal use only; "
                 "redistribution requires a licence. History since 2023.",
)


def parse_stoxx(text: str, symbol: str) -> list[BarRecord]:
    out = []
    for line in text.splitlines():
        parts = [p.strip() for p in line.split(";")]
        if len(parts) >= 3 and parts[1].upper() == STOXX[symbol].upper() and parts[2]:
            try:
                out.append(BarRecord(symbol, datetime.strptime(parts[0], "%d.%m.%Y").date(), float(parts[2])))
            except ValueError:
                continue
    if not out:
        raise ProviderError(f"STOXX: no values for {symbol}")
    return out


def parse_nikkei(text: str) -> list[BarRecord]:
    out = []
    for row in csv.reader(io.StringIO(text.lstrip("﻿"))):
        if len(row) < 5:
            continue
        try:
            d = datetime.strptime(row[0].strip(), "%Y/%m/%d").date()
            c, o, h, lo = (float(x.replace(",", "")) for x in row[1:5])
        except ValueError:
            continue  # header and footer lines
        out.append(BarRecord("N225", d, c, open=o, high=h, low=lo))
    if not out:
        raise ProviderError("Nikkei: no values in the CSV")
    return out


class StoxxProvider(HttpProvider):
    source = STOXX_SOURCE
    covers_instruments = tuple(STOXX)

    def __init__(self, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)

    def fetch(self) -> ProviderBundle:
        bars = []
        for sym, code in STOXX.items():
            bars += parse_stoxx(self.get(STOXX_URL.format(code=code)).text, sym)
        return ProviderBundle(bars=bars, bars_mode="merge")


class NikkeiProvider(HttpProvider):
    source = NIKKEI_SOURCE
    covers_instruments = ("N225",)

    def __init__(self, start: date, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.start = start

    def fetch(self) -> ProviderBundle:
        bars = [b for b in parse_nikkei(self.get(NIKKEI_URL).text) if b.date >= self.start]
        return ProviderBundle(bars=bars, bars_mode="merge")
