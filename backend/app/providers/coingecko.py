"""CoinGecko public API adapter: daily crypto prices and volumes. No key required (public tier).

What the public tier actually provides (verified against the live API):
* ``/coins/{id}/market_chart?interval=daily`` returns one price and total-volume point per day at
  00:00 UTC, **for at most the last 365 days**; longer windows return HTTP 401 without a paid key.
* ``/coins/{id}/ohlc`` returns multi-day candles at this range, so no daily OHLC is available.

Each stored bar is therefore a daily *close snapshot at 00:00 UTC* with volume and no open/high/low,
and the trailing intraday point is dropped. CoinGecko requires attribution on the free tier and
limits call volume, so the adapter waits between requests.
"""

from __future__ import annotations

from datetime import UTC, date, datetime

import httpx

from app.providers.base import BarRecord, HttpProvider, ProviderBundle, ProviderError, SourceInfo

API = "https://api.coingecko.com/api/v3"

COINGECKO_SOURCE = SourceInfo(
    id="coingecko",
    name="CoinGecko - public API",
    kind="commercial",
    is_demo=False,
    freshness="eod",
    url="https://www.coingecko.com/en/api",
    license_note="Data provided by CoinGecko (attribution required). Daily snapshots at 00:00 UTC; "
                 "public tier limited to the last 365 days.",
)

COINS = {"BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana"}


def parse_market_chart(instrument_id: str, payload: dict) -> list[BarRecord]:
    prices = payload.get("prices")
    if not isinstance(prices, list) or not prices:
        raise ProviderError(f"CoinGecko: no prices for {instrument_id}")
    volumes = {int(t): v for t, v in payload.get("total_volumes") or []}
    by_day: dict[date, BarRecord] = {}
    for t, price in prices:
        ts = datetime.fromtimestamp(int(t) / 1000, tz=UTC)
        if ts.hour or ts.minute:  # trailing intraday "now" point: not a daily snapshot
            continue
        by_day[ts.date()] = BarRecord(instrument_id, ts.date(), float(price), volume=volumes.get(int(t)))
    return [by_day[d] for d in sorted(by_day)]


class CoinGeckoProvider(HttpProvider):
    source = COINGECKO_SOURCE
    covers_instruments = tuple(COINS)
    min_interval_seconds = 2.5  # public tier: a few calls per minute

    def __init__(self, timeout: float = 15.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)

    def fetch(self) -> ProviderBundle:
        bars: list[BarRecord] = []
        for inst, coin in COINS.items():
            resp = self.get(f"{API}/coins/{coin}/market_chart", {"vs_currency": "usd", "days": "365",
                                                                 "interval": "daily"})
            bars += parse_market_chart(inst, resp.json())
        return ProviderBundle(bars=bars)
