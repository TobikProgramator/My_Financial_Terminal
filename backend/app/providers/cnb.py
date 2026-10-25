"""Czech National Bank (CNB) daily FX fixing adapter.

Public text files, no API key. Format (documented by the CNB):

    daily.txt
        23.10.2026 #206
        Country|Currency|Amount|Code|Rate
        EMU|euro|1|EUR|24.320
        USA|dollar|1|USD|20.929

    year.txt?year=YYYY
        Date|1 AUD|...|1 EUR|...|1 USD|...
        02.01.2026|15.001|...|24.950|...|23.120|...

The fixing is published once per business day (around 14:30 Prague time). It is an *official
reference rate*, not a tradable real-time quote; the adapter labels it ``eod``. The CNB permits
reuse of its published exchange rates with attribution - verify current terms before production use.
"""

from __future__ import annotations

from datetime import date, datetime

import httpx

from app.providers.base import (
    BarRecord,
    Provider,
    ProviderBundle,
    ProviderError,
    RateLimiter,
    SourceInfo,
)

BASE = (
    "https://www.cnb.cz/en/financial-markets/foreign-exchange-market/"
    "central-bank-exchange-rate-fixing/central-bank-exchange-rate-fixing/"
)

CNB_SOURCE = SourceInfo(
    id="cnb",
    name="Czech National Bank - FX fixing",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://www.cnb.cz/en/financial-markets/foreign-exchange-market/",
    license_note="Official CNB reference rates, published daily on business days. Attribution required.",
)

# instrument id -> currency code in CNB files (rates are CZK per `amount` units)
PAIRS = {"EURCZK": "EUR", "USDCZK": "USD"}


def parse_year_file(text: str) -> dict[str, list[tuple[date, float]]]:
    """Parse a CNB year.txt file into {currency_code: [(date, czk_per_unit), ...]}.

    The CNB occasionally re-issues headers mid-file when currencies are added or removed, so headers
    are re-read whenever a line starts with ``Date``.
    """
    out: dict[str, list[tuple[date, float]]] = {}
    columns: list[tuple[str, float]] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        parts = line.split("|")
        if parts[0] == "Date":
            columns = []
            for h in parts[1:]:
                amount, code = h.split(" ", 1)
                columns.append((code.strip(), float(amount)))
            continue
        if not columns:
            raise ProviderError("CNB year file: data row before header")
        d = datetime.strptime(parts[0], "%d.%m.%Y").date()
        for (code, amount), value in zip(columns, parts[1:], strict=False):
            if value:
                out.setdefault(code, []).append((d, float(value.replace(",", ".")) / amount))
    return out


def parse_daily_file(text: str) -> tuple[date, dict[str, float]]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if len(lines) < 3:
        raise ProviderError("CNB daily file: too short")
    d = datetime.strptime(lines[0].split(" ")[0], "%d.%m.%Y").date()
    rates: dict[str, float] = {}
    for ln in lines[2:]:
        _country, _name, amount, code, rate = ln.split("|")
        rates[code] = float(rate.replace(",", ".")) / float(amount)
    return d, rates


class CNBFxProvider(Provider):
    source = CNB_SOURCE
    covers_instruments = ("EURCZK", "USDCZK")

    def __init__(self, years: list[int], timeout: float = 10.0, client: httpx.Client | None = None):
        self.years = years
        self.client = client or httpx.Client(timeout=timeout, headers={"User-Agent": "fi-platform/0.1"})
        self.limiter = RateLimiter(min_interval_seconds=1.0)  # be polite: one file per second

    def _get(self, url: str) -> str:
        self.limiter.wait()
        try:
            resp = self.client.get(url)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"CNB request failed: {exc}") from exc
        return resp.text

    def fetch(self) -> ProviderBundle:
        bars: list[BarRecord] = []
        for year in self.years:
            series = parse_year_file(self._get(f"{BASE}year.txt?year={year}"))
            for inst, code in PAIRS.items():
                bars.extend(BarRecord(inst, d, round(v, 4)) for d, v in series.get(code, []))
        if not bars:
            raise ProviderError("CNB returned no usable rows")
        # Instruments already exist (catalogued by the demo provider); this adapter only supplies bars.
        return ProviderBundle(bars=bars)


REPO_URL = "https://www.cnb.cz/en/faq/.galleries/development_of_the_cnb_2w_repo_rate.txt"

CNB_RATES_SOURCE = SourceInfo(
    id="cnb_rates",
    name="Czech National Bank - repo rate history",
    kind="official",
    is_demo=False,
    freshness="eod",
    url="https://www.cnb.cz/en/faq/How-has-the-CNB-two-week-repo-rate-changed-over-time/",
    license_note="Official CNB two-week repo rate, listed by the date each change took effect. Attribution required.",
)


def parse_repo_history(text: str) -> list[tuple[date, float]]:
    """``VALID_FROM|CNB_REPO_RATE_IN_%`` rows such as ``20260924|3.25`` (the file starts with a BOM)."""
    rows = []
    for line in text.lstrip("\ufeff").splitlines():
        parts = line.strip().split("|")
        if len(parts) != 2 or not parts[0].isdigit():
            continue
        rows.append((datetime.strptime(parts[0], "%Y%m%d").date(), float(parts[1].replace(",", "."))))
    if not rows:
        raise ProviderError("CNB repo history: no rows")
    return sorted(rows)


class CNBRatesProvider(Provider):
    source = CNB_RATES_SOURCE
    covers_indicators = ("CNB_REPO",)

    def __init__(self, timeout: float = 10.0, client: httpx.Client | None = None):
        self.client = client or httpx.Client(timeout=timeout, headers={"User-Agent": "fi-platform/0.1"})

    def fetch(self) -> ProviderBundle:
        try:
            resp = self.client.get(REPO_URL)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise ProviderError(f"CNB repo history request failed: {exc}") from exc
        from app.providers.base import ObservationRecord

        obs = [ObservationRecord("CNB_REPO", d, v, released_at=d) for d, v in parse_repo_history(resp.text)]
        return ProviderBundle(observations=obs)
