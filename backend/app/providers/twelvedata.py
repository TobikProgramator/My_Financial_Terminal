"""Twelve Data adapter: daily prices for US-listed stocks and ETFs. Needs ``TWELVE_DATA_API_KEY``.

Free key at https://twelvedata.com/pricing (Basic plan: 800 requests/day, 8 per minute). Verified against
the live API with Twelve Data's public ``demo`` key, which serves AAPL only.

* ``time_series`` daily bars are **split-adjusted** by the provider (AAPL's 2020 4:1 split is already
  reflected), not dividend-adjusted, so returns are price returns.
* The first run loads up to ``HISTORY_YEARS`` per symbol; later runs fetch the last 30 sessions and merge, so
  a daily refresh costs one request per instrument.
* Errors come back as ``{"status": "error", "code": ..., "message": ...}``, sometimes with HTTP 200. A
  symbol the plan does not cover (European listings on the free plan) is logged and skipped. A rate limit
  stops the run, and what was fetched so far is still stored.
"""

from __future__ import annotations

from datetime import date

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

API = "https://api.twelvedata.com/time_series"

TWELVE_DATA_SOURCE = SourceInfo(
    id="twelvedata",
    name="Twelve Data",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://twelvedata.com/",
    license_note="Twelve Data end-of-day prices (split-adjusted), personal use under Twelve Data's terms. "
                 "Check them before redistributing.",
)

# instrument id -> (symbol, exchange or None). European listings (Xetra, Euronext) need a paid plan, so they are
# not requested; add them here with their exchange on a plan that includes them.
SYMBOLS: dict[str, tuple[str, str | None]] = {
    "AAPL": ("AAPL", None), "MSFT": ("MSFT", None), "NVDA": ("NVDA", None), "AMZN": ("AMZN", None),
    "GOOGL": ("GOOGL", None), "TSLA": ("TSLA", None), "JPM": ("JPM", None), "XOM": ("XOM", None),
    "SPY": ("SPY", None), "QQQ": ("QQQ", None), "TLT": ("TLT", None), "EEM": ("EEM", None),
}


SIMULATED_PROFILE_KEYS = ["shares_out_bn", "eps_ttm", "dps", "revenue_ttm_bn", "revenue_growth", "net_margin",
                          "next_earnings", "employees", "hq", "aum_bn"]


class RateLimited(ProviderError):
    pass


def parse_series(instrument_id: str, payload: dict, currency: str | None = None) -> list[BarRecord]:
    if payload.get("status") == "error" or "values" not in payload:
        code, msg = payload.get("code"), str(payload.get("message", "no data"))[:200]
        if code == 429:
            raise RateLimited(f"Twelve Data rate limit: {msg}")
        raise ProviderError(f"Twelve Data {instrument_id}: {msg}")
    meta = payload.get("meta") or {}
    if currency and meta.get("currency") and meta["currency"] != currency:
        raise ProviderError(f"Twelve Data {instrument_id}: quoted in {meta['currency']}, expected {currency}")
    out = []
    for v in payload["values"]:
        try:
            out.append(BarRecord(instrument_id, date.fromisoformat(v["datetime"][:10]), float(v["close"]),
                                 open=float(v["open"]), high=float(v["high"]), low=float(v["low"]),
                                 volume=float(v["volume"]) if v.get("volume") not in (None, "") else None))
        except (KeyError, ValueError):
            continue
    if not out:
        raise ProviderError(f"Twelve Data {instrument_id}: empty series")
    return sorted(out, key=lambda b: b.date)


class TwelveDataProvider(HttpProvider):
    source = TWELVE_DATA_SOURCE
    covers_instruments = tuple(SYMBOLS)
    min_interval_seconds = 8.0  # free plan: 8 requests per minute

    def __init__(self, api_key: str, start: date, have: dict[str, date | None], currencies: dict[str, str],
                 timeout: float = 20.0, client: httpx.Client | None = None,
                 simulated_profile_ids: set[str] | None = None):
        super().__init__(timeout, client)
        if not api_key:
            raise ProviderError("Twelve Data: TWELVE_DATA_API_KEY is not set")
        self.api_key, self.start, self.have, self.currencies = api_key, start, have, currencies
        # instruments whose fundamentals are still simulated: removed once the price is real, so a real
        # price is never divided by a simulated EPS (real fundamentals come from Alpha Vantage)
        self.simulated_profile_ids = simulated_profile_ids or set()

    def fetch(self) -> ProviderBundle:
        bundle = ProviderBundle(bars_mode="merge")
        done, failed = [], []
        for iid, (sym, exchange) in SYMBOLS.items():
            if iid not in self.currencies:
                continue
            params = {"symbol": sym, "interval": "1day", "apikey": self.api_key, "order": "ASC"}
            if exchange:
                params["exchange"] = exchange
            if self.have.get(iid):
                params["outputsize"] = "30"
            else:
                params.update({"start_date": self.start.isoformat(), "outputsize": "5000"})
            try:
                bars = parse_series(iid, self.get(API, params).json(), self.currencies.get(iid))
            except RateLimited as exc:
                failed.append(str(exc))
                break
            except (ProviderError, ValueError) as exc:
                failed.append(str(exc))
                continue
            bundle.bars += [b for b in bars if b.date >= self.start]
            if iid in self.simulated_profile_ids:
                bundle.profile_removals[iid] = SIMULATED_PROFILE_KEYS
            done.append(iid)
        if not done:
            raise ProviderError("; ".join(failed) or "Twelve Data returned no data")
        bundle.notes += failed
        return bundle
