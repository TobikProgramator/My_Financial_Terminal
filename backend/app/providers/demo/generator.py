"""Deterministic simulated price history.

The same code always yields the same dataset (fixed seeds, fixed as-of date), so charts, summary
statistics, news "facts" and tests agree with each other on every machine.

Method
------
1. Shared daily factor shocks (equity, tech, Europe, Czech, crypto, oil, metals, USD, rates) give
   instruments realistic co-movement. Each factor also has a regime-dependent drift, so 2022 looks
   like a bear market, 2023-24 like a recovery, and so on.
2. log level = trend + deviation. The trend accumulates the loaded regime drifts; the deviation is a
   slowly mean-reverting process fed by daily shocks (loaded factors + idiosyncratic noise +
   scheduled event shocks). Daily volatility and correlation stay realistic while five-year paths
   cannot wander to implausible levels.
3. A linear (Brownian-bridge) correction pins the path to the catalog's start and end level without
   altering the day-to-day shape around the event shocks the demo news items describe.
"""

from __future__ import annotations

import math
import zlib
from datetime import date, timedelta

import numpy as np

from app.providers.base import BarRecord
from app.providers.demo.catalog import SPEC_BY_ID, SPECS, Spec

AS_OF = date(2026, 10, 23)  # Friday - the last simulated trading day
START = date(2021, 10, 25)

FACTOR_VOL = {  # daily
    "eq": 0.0095,
    "tech": 0.0075,
    "eu": 0.0050,
    "cz": 0.0050,
    "crypto": 0.0280,
    "oil": 0.0165,
    "metal": 0.0085,
    "usd": 0.0040,
    "rates": 4.0,  # basis points
}
WEEKEND_FACTORS = {"crypto"}
# Seed variants chosen once so that no simulated path wanders to implausible extremes
# (e.g. Brent above its 2022 historical range). Changing a salt changes the dataset.
SEED_SALT: dict[str, int] = {"factor:oil": 1, "ASML": 2}
MEAN_REVERSION_HALF_LIFE = 140  # trading days
_KAPPA = math.log(2) / MEAN_REVERSION_HALF_LIFE

# (from date, annualised drift). Rates drift is in bp per year.
REGIMES: dict[str, list[tuple[date, float]]] = {
    "eq": [(date(2021, 10, 1), 0.15), (date(2022, 1, 1), -0.24), (date(2022, 10, 15), 0.12),
           (date(2023, 1, 1), 0.20), (date(2024, 1, 1), 0.21), (date(2025, 2, 15), -0.30),
           (date(2025, 4, 10), 0.22), (date(2026, 1, 1), 0.11)],
    "tech": [(date(2021, 10, 1), 0.05), (date(2022, 1, 1), -0.18), (date(2023, 1, 1), 0.28),
             (date(2024, 1, 1), 0.10), (date(2025, 1, 1), 0.06), (date(2026, 1, 1), 0.04)],
    "eu": [(date(2021, 10, 1), 0.0), (date(2022, 2, 20), -0.12), (date(2022, 10, 1), 0.05),
           (date(2025, 1, 1), 0.12), (date(2026, 1, 1), 0.03)],
    "cz": [(date(2021, 10, 1), 0.05), (date(2022, 3, 1), -0.08), (date(2023, 1, 1), 0.10),
           (date(2025, 1, 1), 0.14), (date(2026, 1, 1), 0.06)],
    "crypto": [(date(2021, 10, 1), 0.40), (date(2021, 11, 15), -0.75), (date(2023, 1, 1), 1.10),
               (date(2024, 3, 15), -0.10), (date(2024, 10, 1), 0.90), (date(2025, 1, 25), -0.20),
               (date(2026, 1, 1), 0.05)],
    "oil": [(date(2021, 10, 1), 0.20), (date(2022, 2, 20), 0.30), (date(2022, 6, 15), -0.35),
            (date(2023, 7, 1), 0.05), (date(2024, 4, 1), -0.15), (date(2026, 1, 1), -0.05)],
    "metal": [(date(2021, 10, 1), 0.0), (date(2022, 4, 1), -0.08), (date(2022, 11, 1), 0.10),
              (date(2024, 2, 15), 0.30), (date(2025, 1, 1), 0.38), (date(2026, 1, 1), 0.22)],
    "usd": [(date(2021, 10, 1), 0.10), (date(2022, 10, 1), -0.06), (date(2023, 7, 1), 0.02),
            (date(2025, 1, 15), -0.07), (date(2026, 1, 1), 0.0)],
    "rates": [(date(2021, 10, 1), 40.0), (date(2022, 1, 1), 230.0), (date(2023, 1, 1), 25.0),
              (date(2023, 11, 1), -40.0), (date(2024, 10, 1), 30.0), (date(2025, 1, 15), -20.0),
              (date(2026, 1, 1), -15.0)],
}

# Scheduled shocks: (date, "factor:<name>" or instrument id, log-return or bp change).
# These are the dataset events that demo news items and anomalies describe.
SHOCKS: list[tuple[date, str, float]] = [
    (date(2026, 10, 21), "factor:tech", 0.030),
    (date(2026, 10, 21), "NVDA", 0.036),
    (date(2026, 10, 21), "ASML", 0.024),
    (date(2026, 10, 22), "TSLA", -0.082),
    (date(2026, 10, 10), "factor:crypto", -0.092),
    (date(2026, 10, 11), "factor:crypto", 0.021),
    (date(2026, 10, 15), "factor:oil", 0.047),
    (date(2026, 10, 16), "factor:rates", -9.0),
    (date(2026, 10, 16), "factor:eq", 0.011),
    (date(2026, 10, 20), "factor:metal", 0.021),
    (date(2026, 10, 2), "CEZ", 0.052),
    (date(2026, 10, 13), "JPM", 0.034),
    (date(2026, 9, 24), "CZ10Y", -11.0),
    (date(2026, 9, 24), "EURCZK", 0.0060),
    (date(2026, 10, 7), "factor:cz", 0.009),
    (date(2026, 10, 19), "NG", -0.071),
]


def _seed(name: str) -> int:
    salt = SEED_SALT.get(name, 0)
    return zlib.crc32(f"{name}#{salt}".encode() if salt else name.encode())


def calendar_days(start: date = START, end: date = AS_OF) -> list[date]:
    n = (end - start).days + 1
    return [start + timedelta(days=i) for i in range(n)]


def _regime_drift(factor: str, d: date) -> float:
    drift = 0.0
    for since, value in REGIMES.get(factor, []):
        if d >= since:
            drift = value
    return drift


def generate_factors(days: list[date]) -> tuple[dict[str, np.ndarray], dict[str, np.ndarray]]:
    """Return (shocks, drift) per factor, both per calendar day."""
    shocks: dict[str, np.ndarray] = {}
    drifts: dict[str, np.ndarray] = {}
    weekend = np.array([d.weekday() >= 5 for d in days])
    for f, vol in FACTOR_VOL.items():
        rng = np.random.default_rng(_seed(f"factor:{f}"))
        trading_days_per_year = 365 if f in WEEKEND_FACTORS else 252
        drift = np.array([_regime_drift(f, d) / trading_days_per_year for d in days])
        series = rng.standard_normal(len(days)) * vol
        if f not in WEEKEND_FACTORS:
            series[weekend] = 0.0
            drift[weekend] = 0.0
        shocks[f] = series
        drifts[f] = drift
    index = {d: i for i, d in enumerate(days)}
    for d, target, value in SHOCKS:
        if target.startswith("factor:") and d in index:
            shocks[target.split(":", 1)[1]][index[d]] += value
    return shocks, drifts


def _bridge(walk: np.ndarray, start: float, end: float) -> np.ndarray:
    """Pin a cumulative walk to start/end values, preserving its shape."""
    n = len(walk)
    if n < 2:
        return np.full(n, end)
    t = np.arange(n) / (n - 1)
    w = walk - walk[0]
    return start + w + (end - start - w[-1]) * t


def _decimals(spec: Spec, level: float) -> int:
    if spec.quote_type == "yield":
        return 3
    if spec.asset_class == "fx":
        return 3 if level > 50 else 4
    if level < 10:
        return 3
    return 2


class SimulatedMarket:
    """Generates closes (and OHLCV) for every catalog instrument."""

    def __init__(self) -> None:
        self.days = calendar_days()
        self.factors, self.drifts = generate_factors(self.days)
        self.closes: dict[str, tuple[list[date], np.ndarray]] = {}
        for spec in SPECS:
            if spec.tracks is None and spec.derived is None:
                self.closes[spec.id] = self._base_path(spec)
        for spec in SPECS:
            if spec.tracks:
                self.closes[spec.id] = self._tracking_path(spec)
            elif spec.derived == "duration":
                self.closes[spec.id] = self._duration_path(spec)
        for spec in SPECS:
            if spec.derived == "cross_usdczk":
                self.closes[spec.id] = self._cross_path()

    # -- path builders ----------------------------------------------------------------------
    def _trading_mask(self, spec: Spec) -> np.ndarray:
        if spec.calendar == "daily":
            return np.ones(len(self.days), dtype=bool)
        return np.array([d.weekday() < 5 for d in self.days])

    def _base_path(self, spec: Spec) -> tuple[list[date], np.ndarray]:
        rng = np.random.default_rng(_seed(spec.id))
        n = len(self.days)
        ret = rng.standard_normal(n) * spec.idio_vol
        drift = np.zeros(n)
        for f, w in spec.loadings.items():
            ret = ret + w * self.factors[f]
            drift = drift + w * self.drifts[f]
        index = {d: i for i, d in enumerate(self.days)}
        for d, target, value in SHOCKS:
            if target == spec.id and d in index:
                ret[index[d]] += value
        mask = self._trading_mask(spec)
        days = [d for d, m in zip(self.days, mask, strict=True) if m]
        r = ret[mask]
        deviation = np.zeros(len(r))
        for i in range(1, len(r)):
            deviation[i] = (1 - _KAPPA) * deviation[i - 1] + r[i]
        walk = np.cumsum(drift[mask]) + deviation
        if spec.quote_type == "yield":
            # walk is in bp; convert to percent
            path = _bridge(walk / 100.0, spec.start, spec.end)
        else:
            path = np.exp(_bridge(walk, math.log(spec.start), math.log(spec.end)))
        return days, path

    def _tracking_path(self, spec: Spec) -> tuple[list[date], np.ndarray]:
        days, base = self.closes[spec.tracks]  # type: ignore[index]
        rng = np.random.default_rng(_seed(spec.id))
        noise = np.zeros(len(base))
        for i in range(1, len(base)):  # mean-reverting tracking difference
            noise[i] = 0.9 * noise[i - 1] + rng.standard_normal() * spec.idio_vol
        return days, base * spec.profile["ratio"] * np.exp(noise)

    def _duration_path(self, spec: Spec) -> tuple[list[date], np.ndarray]:
        driver = spec.profile["rate_driver"]
        days, yields = self.closes[driver]
        rng = np.random.default_rng(_seed(spec.id))
        dy = np.diff(yields, prepend=yields[0]) / 100.0  # decimal yield change
        carry = yields / 100.0 / 252.0
        r = -spec.profile["duration_years"] * dy + carry + rng.standard_normal(len(days)) * spec.idio_vol
        r[0] = 0.0
        return days, spec.start * np.exp(np.cumsum(r))

    def _cross_path(self) -> tuple[list[date], np.ndarray]:
        days, eurczk = self.closes["EURCZK"]
        _, eurusd = self.closes["EURUSD"]
        return days, eurczk / eurusd

    # -- output ------------------------------------------------------------------------------
    def bars(self) -> list[BarRecord]:
        out: list[BarRecord] = []
        for spec in SPECS:
            days, closes = self.closes[spec.id]
            rng = np.random.default_rng(_seed(spec.id + ":ohlc"))
            prev = closes[0]
            sd = max(spec.idio_vol, 0.004) if spec.quote_type == "price" else 0.0
            for i, (d, c) in enumerate(zip(days, closes, strict=True)):
                dec = _decimals(spec, c)
                close = round(float(c), dec)
                if spec.quote_type == "yield":
                    out.append(BarRecord(spec.id, d, close))
                    prev = c
                    continue
                o = prev * math.exp(rng.normal(0, 0.3 * sd)) if i else c
                hi = max(o, c) * math.exp(abs(rng.normal(0, 0.6 * sd)))
                lo = min(o, c) * math.exp(-abs(rng.normal(0, 0.6 * sd)))
                vol = None
                if spec.volume_base:
                    move = abs(math.log(c / prev)) if prev else 0.0
                    vol = round(spec.volume_base * math.exp(rng.normal(0, 0.25)) * (1 + 2 * move / sd))
                out.append(BarRecord(spec.id, d, close, round(o, dec), round(hi, dec), round(lo, dec), vol))
                prev = c
        return out


def spec(instrument_id: str) -> Spec:
    return SPEC_BY_ID[instrument_id]
