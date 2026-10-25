"""Prague Stock Exchange (Burza cenných papírů Praha) official daily price lists. Public, no key.

``http://ftp.pse.cz/Results.ak/`` holds one zip per trading day (``plYYMMDD.zip``; older years in
sub-folders), published about 120 minutes after the close. The PSE states that this price list is free
of charge and **may be freely disseminated** (``ftp.pse.cz/readmeen.htm``). Each zip contains
``BO<date>.csv`` (cp1250) with ISIN, name, BIC, date, open, close, low, high, volume, turnover, trades.

Prices are not adjusted for dividends (price return). The adapter merges day by day: the first run
backfills the configured history, later runs only fetch days that are not stored yet.
"""

from __future__ import annotations

import csv
import io
import re
import zipfile
from datetime import date, datetime

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

ROOT = "http://ftp.pse.cz/Results.ak/"

PSE_SOURCE = SourceInfo(
    id="pse",
    name="Prague Stock Exchange - official price list",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://www.pse.cz/en/download-files",
    license_note="Official PSE daily price list (Results.ak), published free of charge and freely "
                 "disseminable. Close-to-close prices, not adjusted for dividends.",
)

# instrument id -> ISIN
SHARES = {"CEZ": "CZ0005112300", "KOMB": "CZ0008019106", "ERBAG": "AT0000652011", "MONET": "CZ0008040318"}
FILE = re.compile(r"pl(\d{6})\.zip", re.IGNORECASE)


def _num(s: str) -> float:
    return float(s.strip() or 0)


def parse_bo(text: str) -> list[BarRecord]:
    by_isin = {v: k for k, v in SHARES.items()}
    out = []
    for row in csv.reader(io.StringIO(text)):
        if len(row) < 9 or row[0].strip() not in by_isin:
            continue
        d = datetime.strptime(row[3].strip(), "%Y/%m/%d").date()
        o, c, lo, hi, vol = (_num(x) for x in row[4:9])
        if c <= 0:
            continue
        traded = o > 0 and lo > 0 and hi > 0
        out.append(BarRecord(by_isin[row[0].strip()], d, c, open=o if traded else None, high=hi if traded else None,
                             low=lo if traded else None, volume=vol if traded else None))
    return out


def parse_zip(content: bytes) -> list[BarRecord]:
    try:
        z = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise ProviderError(f"PSE: not a zip file ({exc})") from exc
    name = next((n for n in z.namelist() if n.upper().startswith("BO")), None)
    if name is None:
        raise ProviderError("PSE: price-list zip without a BO file")
    return parse_bo(z.read(name).decode("cp1250", errors="replace"))


def list_files(html: str) -> list[tuple[date, str]]:
    out = []
    for m in FILE.finditer(html):
        d = datetime.strptime(m.group(1), "%y%m%d").date()
        out.append((d, m.group(0)))
    return sorted(set(out))


class PSEProvider(HttpProvider):
    source = PSE_SOURCE
    covers_instruments = tuple(SHARES)
    min_interval_seconds = 0.2

    def __init__(self, start: date, have_through: date | None = None, max_files: int = 1500,
                 timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.start, self.have_through, self.max_files = start, have_through, max_files

    def fetch(self) -> ProviderBundle:
        first = max(self.start, self.have_through) if self.have_through else self.start
        listings = [ROOT] + [f"{ROOT}{y}/" for y in range(first.year, date.today().year) if y <= 2024]
        files: list[tuple[date, str]] = []
        for url in listings:
            files += [(d, url + n) for d, n in list_files(self.get(url).text)]
        wanted = sorted({(d, u) for d, u in files if d > (self.have_through or date.min) and d >= self.start})
        if not wanted:
            if self.have_through:
                return ProviderBundle(bars_mode="merge", notes=["no new trading days"])
            raise ProviderError("PSE: no price-list files found")
        bars: list[BarRecord] = []
        for _d, url in wanted[-self.max_files:]:
            bars += parse_zip(self.get(url).content)
        if not bars:
            raise ProviderError("PSE: price lists contained none of the tracked shares")
        return ProviderBundle(bars=bars, bars_mode="merge")
