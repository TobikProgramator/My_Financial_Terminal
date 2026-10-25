"""Alpha Vantage adapter: fallback daily prices for US-listed stocks and ETFs (used when no Twelve Data key).

Requires ``ALPHA_VANTAGE_API_KEY``. Verified against the live API with a free key (24 Oct 2026):

* ``TIME_SERIES_DAILY`` with ``outputsize=full`` is **premium**; the free tier returns the last 100
  sessions (``compact``). The adapter merges, so history accumulates from the first run.
* ``TIME_SERIES_DAILY`` is **not split-adjusted**; the adapter fetches ``SPLITS`` and adjusts prices
  (÷ factor) and volumes (× factor) itself. If split data is unavailable the symbol is skipped, not stored
  unadjusted.
* ``OVERVIEW`` (fundamentals) is **premium**; fundamentals come from SEC EDGAR instead.
* The free tier allows **25 requests per day** (2 per instrument here); the budget is tracked in
  ``data/alphavantage_usage.json`` and the stalest instruments go first.
* Rate-limit, premium and invalid-key answers come back as HTTP 200 with an ``Information``/``Note``
  message; they become visible provider errors, never empty data.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

API = "https://www.alphavantage.co/query"

ALPHA_VANTAGE_SOURCE = SourceInfo(
    id="alphavantage",
    name="Alpha Vantage",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://www.alphavantage.co/",
    license_note="Alpha Vantage free tier: end-of-day prices (split-adjusted here) and company overview data. "
                 "Personal use under Alpha Vantage's terms; check them before redistributing.",
)

EQUITIES = ("AAPL", "MSFT", "NVDA", "AMZN", "GOOGL", "TSLA", "JPM", "XOM", "SAP")
# Alpha Vantage symbols where they differ from ours: SAP's primary listing on Xetra (".DEX", in EUR)
AV_SYMBOLS = {"SAP": "SAP.DEX"}
ETFS = ("SPY", "QQQ", "TLT", "EEM")
# simulated profile fields that must not sit next to a real price
SIMULATED_PROFILE_KEYS = ["shares_out_bn", "eps_ttm", "dps", "revenue_ttm_bn", "revenue_growth", "net_margin",
                          "next_earnings", "employees", "hq", "aum_bn"]


class BudgetExhausted(ProviderError):
    pass


def check_payload(payload: dict, what: str) -> dict:
    for key in ("Error Message", "Information", "Note"):
        if key in payload:
            msg = str(payload[key])
            raise BudgetExhausted(f"Alpha Vantage ({what}): {msg[:220]}") if key != "Error Message" \
                else ProviderError(f"Alpha Vantage ({what}): {msg[:220]}")
    return payload


def parse_daily(instrument_id: str, payload: dict) -> list[BarRecord]:
    ts = check_payload(payload, f"daily {instrument_id}").get("Time Series (Daily)")
    if not isinstance(ts, dict) or not ts:
        raise ProviderError(f"Alpha Vantage: no daily series for {instrument_id}")
    bars = []
    for d, row in ts.items():
        bars.append(BarRecord(instrument_id, date.fromisoformat(d), float(row["4. close"]),
                              open=float(row["1. open"]), high=float(row["2. high"]), low=float(row["3. low"]),
                              volume=float(row["5. volume"])))
    return sorted(bars, key=lambda b: b.date)


def parse_splits(payload: dict) -> list[tuple[date, float]]:
    data = check_payload(payload, "splits").get("data") or []
    out = []
    for s in data:
        f = float(s["split_factor"])
        if f > 0 and f != 1:
            out.append((date.fromisoformat(s["effective_date"]), f))
    return sorted(out)


def adjust_for_splits(bars: list[BarRecord], splits: list[tuple[date, float]]) -> list[BarRecord]:
    """Express all history in today's share terms: before each split, prices ÷ factor and volume × factor."""
    out = []
    for b in bars:
        factor = 1.0
        for eff, f in splits:
            if b.date < eff:
                factor *= f
        if factor == 1.0:
            out.append(b)
            continue
        out.append(BarRecord(b.instrument_id, b.date, b.close / factor,
                             open=b.open / factor if b.open is not None else None,
                             high=b.high / factor if b.high is not None else None,
                             low=b.low / factor if b.low is not None else None,
                             volume=b.volume * factor if b.volume is not None else None))
    return out


class UsageLedger:
    """Requests made today, persisted so restarts and manual refreshes share one daily budget."""

    def __init__(self, path: Path, limit: int):
        self.path, self.limit = path, limit

    def _load(self) -> dict:
        try:
            return json.loads(self.path.read_text())
        except (OSError, ValueError):
            return {}

    def used_today(self) -> int:
        return int(self._load().get(date.today().isoformat(), 0))

    def remaining(self) -> int:
        return max(0, self.limit - self.used_today())

    def record(self, n: int = 1) -> None:
        d = self._load()
        today = date.today().isoformat()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps({today: int(d.get(today, 0)) + n}))


class AlphaVantageProvider(HttpProvider):
    source = ALPHA_VANTAGE_SOURCE
    covers_instruments = EQUITIES + ETFS
    min_interval_seconds = 1.5  # free tier also limits bursts

    def __init__(self, api_key: str, ledger: UsageLedger, order: list[str], start: date,
                 currencies: dict[str, str], timeout: float = 20.0, client: httpx.Client | None = None,
                 symbols: dict[str, str] | None = None, simulated_profile_ids: set[str] | None = None):
        super().__init__(timeout, client)
        if not api_key:
            raise ProviderError("Alpha Vantage: ALPHA_VANTAGE_API_KEY is not set")
        self.api_key, self.ledger, self.order, self.start = api_key, ledger, order, start
        self.currencies = currencies
        self.symbols = symbols or {i: AV_SYMBOLS.get(i, i) for i in self.covers_instruments}
        self.simulated_profile_ids = simulated_profile_ids or set()

    def _call(self, params: dict) -> dict:
        if self.ledger.remaining() <= 0:
            raise BudgetExhausted("Alpha Vantage: daily request budget used up; the rest refresh tomorrow")
        resp = self.get(API, {**params, "apikey": self.api_key})
        self.ledger.record()
        try:
            return resp.json()
        except ValueError as exc:
            raise ProviderError(f"Alpha Vantage: non-JSON response ({exc})") from exc

    def fetch(self) -> ProviderBundle:
        bundle = ProviderBundle(bars_mode="merge")
        done: list[str] = []
        failed: list[str] = []
        stop_reason = None
        for iid in self.order:
            if self.ledger.remaining() < 2:
                stop_reason = "daily request budget reached"
                break
            sym = self.symbols[iid]
            try:
                bars = parse_daily(iid, self._call({"function": "TIME_SERIES_DAILY", "symbol": sym,
                                                    "outputsize": "compact"}))
                splits = parse_splits(self._call({"function": "SPLITS", "symbol": sym}))
            except BudgetExhausted as exc:
                stop_reason = str(exc)
                break
            except ProviderError as exc:  # one symbol failing (unsupported listing, no data) is not fatal
                failed.append(f"{iid}: {exc}")
                continue
            bundle.bars += [b for b in adjust_for_splits(bars, splits) if b.date >= self.start]
            if iid in self.simulated_profile_ids:
                bundle.profile_removals[iid] = SIMULATED_PROFILE_KEYS  # never a real price over a simulated EPS
            done.append(iid)
        if not done:
            raise ProviderError("; ".join(filter(None, [stop_reason, *failed])) or "Alpha Vantage returned no data")
        bundle.notes += failed
        if stop_reason:
            bundle.notes.append(f"stopped after {', '.join(done)}: {stop_reason}")
        return bundle


def refresh_order(candidates: list[str], last_real_update: dict[str, datetime | None]) -> list[str]:
    """Instruments never fetched first, then the least recently updated."""
    return sorted(candidates,
                  key=lambda i: (last_real_update.get(i) is not None, last_real_update.get(i) or datetime.min))
