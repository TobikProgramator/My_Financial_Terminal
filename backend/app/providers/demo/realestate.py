"""Illustrative Czech residential real-estate dataset (14 NUTS-3 regions, 2016 onwards). Tests only.

Levels are rough, rounded ballparks chosen to be *plausible*; they are **not** ČSÚ statistics. It emits
the same series as the ČSÚ adapter (``providers/czso.py``): annual flat and house prices per m2, a
quarterly flat price index and annual wages, plus national (``CZ``) population-weighted figures.
"""

from __future__ import annotations

import math
import zlib
from datetime import date

import numpy as np

from app.providers.base import RegionRecord, ReSeriesRecord
from app.providers.czregions import region_records

# id: population, flat price/m2 2016Q1 -> 2026Q3, gross wage 2016 -> 2026, cycle beta
PARAMS = {
    "PHA": (1_397_000, 62_000, 148_000, 35_600, 64_500, 1.15),
    "STC": (1_455_000, 32_000, 82_000, 28_200, 49_800, 1.05),
    "JHC": (650_000, 25_000, 70_000, 25_100, 44_300, 0.95),
    "PLK": (610_000, 27_000, 72_000, 26_600, 46_400, 1.0),
    "KVK": (285_000, 15_000, 45_000, 23_500, 41_200, 0.9),
    "ULK": (795_000, 11_000, 36_000, 24_500, 42_600, 0.9),
    "LBK": (445_000, 23_000, 64_000, 25_000, 44_100, 0.95),
    "HKK": (553_000, 27_000, 72_000, 25_500, 45_000, 0.95),
    "PAK": (527_000, 24_000, 66_000, 25_000, 44_200, 0.95),
    "VYS": (512_000, 20_000, 56_000, 25_000, 44_000, 0.9),
    "JMK": (1_227_000, 38_000, 108_000, 27_200, 48_300, 1.1),
    "OLK": (625_000, 24_000, 69_000, 24_800, 43_500, 0.95),
    "ZLK": (575_000, 23_000, 63_000, 24_500, 43_100, 0.9),
    "MSK": (1_180_000, 17_000, 50_000, 24_500, 43_400, 1.0),
}
HOUSE_DISCOUNT = 0.8  # family houses sell for less per m2 than flats

FIRST_QUARTER = date(2016, 1, 1)
LAST_QUARTER = date(2026, 7, 1)  # 2026 Q3


def quarters() -> list[date]:
    out, y, q = [], FIRST_QUARTER.year, 1
    while date(y, 3 * q - 2, 1) <= LAST_QUARTER:
        out.append(date(y, 3 * q - 2, 1))
        y, q = (y + 1, 1) if q == 4 else (y, q + 1)
    return out


def _national_cycle(q: date) -> float:
    """Quarterly price growth of the national cycle (log)."""
    y = q.year + (q.month - 1) / 12
    if y < 2020:
        return 0.025
    if y < 2021:
        return 0.015
    if y < 2022:
        return 0.045
    if y < 2022.5:
        return 0.030
    if y < 2023.5:
        return -0.020
    if y < 2024:
        return 0.000
    if y < 2025:
        return 0.018
    return 0.022


def _bridge(walk: np.ndarray, start: float, end: float) -> np.ndarray:
    t = np.arange(len(walk)) / (len(walk) - 1)
    w = walk - walk[0]
    return start + w + (end - start - w[-1]) * t


def regions() -> list[RegionRecord]:
    return region_records({rid: p[0] for rid, p in PARAMS.items()})


def series() -> list[ReSeriesRecord]:
    qs = quarters()
    out: list[ReSeriesRecord] = []
    weighted: dict[tuple[str, date], float] = {}
    total_pop = sum(p[0] for p in PARAMS.values())
    full_years = sorted({q.year for q in qs if date(q.year, 10, 1) in qs})

    def add(rid: str, metric: str, period: date, value: float, pop: int) -> None:
        out.append(ReSeriesRecord(rid, metric, period, value))
        weighted[(metric, period)] = weighted.get((metric, period), 0.0) + value * pop / total_pop

    for rid, (pop, p0, p1, w0, w1, beta) in PARAMS.items():
        rng = np.random.default_rng(zlib.crc32(f"re:{rid}".encode()))
        walk = np.cumsum([beta * _national_cycle(q) + rng.normal(0, 0.008) for q in qs])
        prices = np.exp(_bridge(walk, math.log(p0), math.log(p1)))
        wages = np.exp(np.linspace(math.log(w0), math.log(w1), len(qs)))
        for q, p in zip(qs, prices, strict=True):
            add(rid, "flat_index", q, round(float(p / prices[0] * 100), 1), pop)
        for y in full_years:
            idx = [i for i, q in enumerate(qs) if q.year == y]
            flat = float(np.mean(prices[idx]))
            add(rid, "flat_price_m2", date(y, 1, 1), round(flat, -2), pop)
            add(rid, "house_price_m2", date(y, 1, 1), round(flat * HOUSE_DISCOUNT, -2), pop)
            add(rid, "wage", date(y, 1, 1), round(float(np.mean(wages[idx])), -2), pop)
    out += [ReSeriesRecord("CZ", metric, period, round(v, 1)) for (metric, period), v in sorted(weighted.items())]
    return out
