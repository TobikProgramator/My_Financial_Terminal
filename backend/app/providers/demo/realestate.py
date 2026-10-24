"""Illustrative Czech residential real-estate dataset (14 NUTS-3 regions, quarterly since 2016).

Levels are rough, rounded ballparks chosen to be *plausible* for the demo; they are **not**
ČSÚ, CNB or listing-portal statistics. The regional pattern (Prague most expensive with the lowest
gross yield; Ústí and Karlovy Vary cheapest with the highest yields) mirrors the commonly reported
structure of the market. See docs/DATA_SOURCES.md for the datasets that would make each metric real.
"""

from __future__ import annotations

import math
import zlib
from datetime import date

import numpy as np

from app.providers.base import RealEstateObsRecord, RegionRecord

# id, name, local name, NUTS3, capital, population, grid col, grid row,
# price/m2 2016Q1 -> 2026Q3, rent/m2 2016Q1 -> 2026Q3, gross wage 2016 -> 2026, cycle beta
REGIONS = [
    ("PHA", "Prague", "Hlavní město Praha", "CZ010", "Prague", 1_397_000, 2, 1, 62_000, 148_000, 265, 455, 35_600, 64_500, 1.15),
    ("STC", "Central Bohemia", "Středočeský kraj", "CZ020", "Prague (seat)", 1_455_000, 1, 1, 32_000, 82_000, 170, 300, 28_200, 49_800, 1.05),
    ("JHC", "South Bohemia", "Jihočeský kraj", "CZ031", "České Budějovice", 650_000, 1, 2, 25_000, 70_000, 150, 265, 25_100, 44_300, 0.95),
    ("PLK", "Plzeň", "Plzeňský kraj", "CZ032", "Plzeň", 610_000, 0, 2, 27_000, 72_000, 160, 285, 26_600, 46_400, 1.0),
    ("KVK", "Karlovy Vary", "Karlovarský kraj", "CZ041", "Karlovy Vary", 285_000, 0, 1, 15_000, 45_000, 120, 215, 23_500, 41_200, 0.9),
    ("ULK", "Ústí nad Labem", "Ústecký kraj", "CZ042", "Ústí nad Labem", 795_000, 1, 0, 11_000, 36_000, 110, 200, 24_500, 42_600, 0.9),
    ("LBK", "Liberec", "Liberecký kraj", "CZ051", "Liberec", 445_000, 2, 0, 23_000, 64_000, 145, 260, 25_000, 44_100, 0.95),
    ("HKK", "Hradec Králové", "Královéhradecký kraj", "CZ052", "Hradec Králové", 553_000, 3, 0, 27_000, 72_000, 155, 275, 25_500, 45_000, 0.95),
    ("PAK", "Pardubice", "Pardubický kraj", "CZ053", "Pardubice", 527_000, 3, 1, 24_000, 66_000, 145, 255, 25_000, 44_200, 0.95),
    ("VYS", "Vysočina", "Kraj Vysočina", "CZ063", "Jihlava", 512_000, 2, 2, 20_000, 56_000, 130, 230, 25_000, 44_000, 0.9),
    ("JMK", "South Moravia", "Jihomoravský kraj", "CZ064", "Brno", 1_227_000, 3, 2, 38_000, 108_000, 210, 380, 27_200, 48_300, 1.1),
    ("OLK", "Olomouc", "Olomoucký kraj", "CZ071", "Olomouc", 625_000, 4, 1, 24_000, 69_000, 150, 270, 24_800, 43_500, 0.95),
    ("ZLK", "Zlín", "Zlínský kraj", "CZ072", "Zlín", 575_000, 4, 2, 23_000, 63_000, 140, 250, 24_500, 43_100, 0.9),
    ("MSK", "Moravia-Silesia", "Moravskoslezský kraj", "CZ080", "Ostrava", 1_180_000, 5, 1, 17_000, 50_000, 120, 235, 24_500, 43_400, 1.0),
]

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


def _rent_cycle(q: date) -> float:
    y = q.year + (q.month - 1) / 12
    if y < 2020:
        return 0.012
    if y < 2021.5:
        return -0.002
    if y < 2024.5:
        return 0.025
    return 0.012


def _bridge(walk: np.ndarray, start: float, end: float) -> np.ndarray:
    t = np.arange(len(walk)) / (len(walk) - 1)
    w = walk - walk[0]
    return start + w + (end - start - w[-1]) * t


def regions() -> list[RegionRecord]:
    return [
        RegionRecord(id=r[0], name=r[1], name_local=r[2], nuts_code=r[3], capital_city=r[4],
                     population=r[5], map_x=r[6], map_y=r[7])
        for r in REGIONS
    ]


def observations() -> list[RealEstateObsRecord]:
    qs = quarters()
    out: list[RealEstateObsRecord] = []
    for r in REGIONS:
        rid, p0, p1, r0, r1, w0, w1, beta = r[0], r[8], r[9], r[10], r[11], r[12], r[13], r[14]
        rng = np.random.default_rng(zlib.crc32(f"re:{rid}".encode()))
        price_walk = np.cumsum([beta * _national_cycle(q) + rng.normal(0, 0.008) for q in qs])
        rent_walk = np.cumsum([_rent_cycle(q) + rng.normal(0, 0.006) for q in qs])
        prices = np.exp(_bridge(price_walk, math.log(p0), math.log(p1)))
        rents = np.exp(_bridge(rent_walk, math.log(r0), math.log(r1)))
        wages = np.exp(np.linspace(math.log(w0), math.log(w1), len(qs)))
        for q, p, rent, w in zip(qs, prices, rents, wages, strict=True):
            out.append(RealEstateObsRecord(rid, q, round(float(p), -2), round(float(rent), 0), round(float(w), -2)))
    return out
