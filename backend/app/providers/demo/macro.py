"""Simulated macroeconomic indicators.

Shapes loosely follow the broad post-2021 narrative (inflation surge, hiking cycle, disinflation,
easing) so the demo reads sensibly, but **values are illustrative, not official statistics**.
"""

from __future__ import annotations

import zlib
from datetime import date

import numpy as np

from app.providers.base import IndicatorRecord, ObservationRecord
from app.providers.demo.generator import AS_OF


def _month_range(start: date, end: date) -> list[date]:
    out, y, m = [], start.year, start.month
    while (y, m) <= (end.year, end.month):
        out.append(date(y, m, 1))
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def _quarter_range(start: date, end: date) -> list[date]:
    return [d for d in _month_range(start, end) if d.month in (1, 4, 7, 10)]


def _interp(periods: list[date], knots: list[tuple[date, float]], noise: float, seed: str) -> list[float]:
    xs = np.array([k[0].toordinal() for k in knots], dtype=float)
    ys = np.array([k[1] for k in knots], dtype=float)
    base = np.interp([p.toordinal() for p in periods], xs, ys)
    rng = np.random.default_rng(zlib.crc32(seed.encode()))
    jitter = rng.standard_normal(len(periods)) * noise
    jitter[-2:] = 0.0  # last two values are pinned so news/calendar text can rely on them
    return [round(float(v), 2) for v in base + jitter]


def _add_months(d: date, months: int, day: int) -> date:
    y, m = d.year, d.month + months
    while m > 12:
        y, m = y + 1, m - 12
    return date(y, m, day)


INDICATORS: list[IndicatorRecord] = [
    IndicatorRecord("US_CPI", "US CPI inflation (YoY)", "US", "inflation", "% YoY", "M",
                    "Year-on-year change in the US consumer price index (all items)."),
    IndicatorRecord("EA_HICP", "Euro area HICP inflation (YoY)", "EU", "inflation", "% YoY", "M",
                    "Harmonised index of consumer prices, euro area, year-on-year."),
    IndicatorRecord("CZ_CPI", "Czech CPI inflation (YoY)", "CZ", "inflation", "% YoY", "M",
                    "Year-on-year change in Czech consumer prices."),
    IndicatorRecord("US_UNRATE", "US unemployment rate", "US", "labour", "%", "M",
                    "Share of the US labour force that is unemployed (U-3)."),
    IndicatorRecord("US_NFP", "US nonfarm payrolls (monthly change)", "US", "labour", "k jobs", "M",
                    "Monthly change in US nonfarm employment, thousands."),
    IndicatorRecord("CZ_UNRATE", "Czech unemployment rate (ILO)", "CZ", "labour", "%", "M",
                    "Czech general unemployment rate, ILO definition."),
    IndicatorRecord("US_GDP", "US real GDP growth (QoQ annualised)", "US", "growth", "% QoQ saar", "Q",
                    "Quarter-on-quarter real GDP growth, seasonally adjusted annualised rate."),
    IndicatorRecord("EA_GDP", "Euro area real GDP growth (YoY)", "EU", "growth", "% YoY", "Q",
                    "Year-on-year real GDP growth, euro area."),
    IndicatorRecord("CZ_GDP", "Czech real GDP growth (YoY)", "CZ", "growth", "% YoY", "Q",
                    "Year-on-year real GDP growth, Czech Republic."),
    IndicatorRecord("FED_FUNDS", "Fed funds target rate (upper bound)", "US", "policy", "%", "D",
                    "Upper bound of the Federal Reserve's federal funds target range."),
    IndicatorRecord("ECB_DFR", "ECB deposit facility rate", "EU", "policy", "%", "D",
                    "Rate on the ECB deposit facility; the euro area's operative policy rate."),
    IndicatorRecord("CNB_REPO", "CNB 2-week repo rate", "CZ", "policy", "%", "D",
                    "The Czech National Bank's main monetary-policy rate."),
    IndicatorRecord("CZ_MORTGAGE", "Czech average new mortgage rate", "CZ", "housing", "%", "M",
                    "Average interest rate on newly issued Czech residential mortgages."),
]

MONTHLY_KNOTS: dict[str, tuple[list[tuple[date, float]], float, int]] = {
    # id: (knots, noise, release day-of-following-month)
    "US_CPI": ([(date(2021, 10, 1), 6.2), (date(2022, 6, 1), 9.1), (date(2022, 12, 1), 6.5),
                (date(2023, 6, 1), 3.0), (date(2024, 6, 1), 3.0), (date(2024, 12, 1), 2.9),
                (date(2025, 6, 1), 2.7), (date(2025, 12, 1), 3.0), (date(2026, 8, 1), 3.0),
                (date(2026, 9, 1), 2.9)], 0.12, 14),
    "EA_HICP": ([(date(2021, 10, 1), 4.1), (date(2022, 10, 1), 10.6), (date(2023, 6, 1), 5.5),
                 (date(2023, 12, 1), 2.9), (date(2024, 9, 1), 1.7), (date(2025, 6, 1), 2.0),
                 (date(2026, 8, 1), 2.0), (date(2026, 9, 1), 2.1)], 0.12, 1),
    "CZ_CPI": ([(date(2021, 10, 1), 5.8), (date(2022, 9, 1), 18.0), (date(2023, 1, 1), 17.5),
                (date(2023, 6, 1), 9.7), (date(2023, 12, 1), 6.9), (date(2024, 1, 1), 2.3),
                (date(2024, 12, 1), 3.0), (date(2025, 6, 1), 2.9), (date(2025, 12, 1), 2.4),
                (date(2026, 8, 1), 2.4), (date(2026, 9, 1), 2.3)], 0.15, 12),
    "US_UNRATE": ([(date(2021, 10, 1), 4.5), (date(2022, 6, 1), 3.6), (date(2023, 4, 1), 3.4),
                   (date(2024, 7, 1), 4.2), (date(2025, 6, 1), 4.1), (date(2026, 8, 1), 4.3),
                   (date(2026, 9, 1), 4.4)], 0.06, 2),
    "US_NFP": ([(date(2021, 10, 1), 550), (date(2022, 6, 1), 400), (date(2023, 6, 1), 230),
                (date(2024, 6, 1), 170), (date(2025, 6, 1), 90), (date(2026, 8, 1), 110),
                (date(2026, 9, 1), 96)], 55.0, 2),
    "CZ_UNRATE": ([(date(2021, 10, 1), 2.8), (date(2022, 6, 1), 2.4), (date(2023, 6, 1), 2.7),
                   (date(2024, 6, 1), 2.8), (date(2025, 6, 1), 2.9), (date(2026, 8, 1), 3.0),
                   (date(2026, 9, 1), 3.0)], 0.07, 2),
    "CZ_MORTGAGE": ([(date(2021, 10, 1), 2.4), (date(2022, 6, 1), 4.5), (date(2023, 3, 1), 6.2),
                     (date(2023, 12, 1), 5.6), (date(2024, 12, 1), 4.7), (date(2025, 12, 1), 4.5),
                     (date(2026, 8, 1), 4.4), (date(2026, 9, 1), 4.35)], 0.04, 5),
}

QUARTERLY_KNOTS: dict[str, tuple[list[tuple[date, float]], float, int]] = {
    # last pinned quarter is 2026Q2; Q3 releases are upcoming calendar events
    "US_GDP": ([(date(2021, 10, 1), 6.9), (date(2022, 1, 1), -1.0), (date(2022, 4, 1), -0.6),
                (date(2022, 7, 1), 2.7), (date(2023, 7, 1), 4.4), (date(2024, 4, 1), 3.0),
                (date(2025, 1, 1), -0.5), (date(2025, 4, 1), 3.3), (date(2026, 1, 1), 1.6),
                (date(2026, 4, 1), 2.1)], 0.3, 28),
    "EA_GDP": ([(date(2021, 10, 1), 4.8), (date(2022, 4, 1), 4.1), (date(2022, 10, 1), 1.8),
                (date(2023, 7, 1), 0.1), (date(2024, 7, 1), 0.9), (date(2025, 4, 1), 1.4),
                (date(2026, 1, 1), 1.2), (date(2026, 4, 1), 1.2)], 0.15, 30),
    "CZ_GDP": ([(date(2021, 10, 1), 3.6), (date(2022, 4, 1), 3.6), (date(2022, 10, 1), 0.1),
                (date(2023, 4, 1), -0.4), (date(2023, 10, 1), 0.2), (date(2024, 7, 1), 1.3),
                (date(2025, 4, 1), 2.4), (date(2026, 1, 1), 2.5), (date(2026, 4, 1), 2.3)], 0.2, 30),
}

POLICY_STEPS: dict[str, list[tuple[date, float]]] = {
    "FED_FUNDS": [(date(2021, 10, 1), 0.25), (date(2022, 3, 16), 0.50), (date(2022, 5, 4), 1.00),
                  (date(2022, 6, 15), 1.75), (date(2022, 7, 27), 2.50), (date(2022, 9, 21), 3.25),
                  (date(2022, 11, 2), 4.00), (date(2022, 12, 14), 4.50), (date(2023, 2, 1), 4.75),
                  (date(2023, 3, 22), 5.00), (date(2023, 5, 3), 5.25), (date(2023, 7, 26), 5.50),
                  (date(2024, 9, 18), 5.00), (date(2024, 11, 7), 4.75), (date(2024, 12, 18), 4.50),
                  (date(2025, 9, 17), 4.25), (date(2025, 10, 29), 4.00), (date(2025, 12, 10), 3.75),
                  (date(2026, 6, 17), 3.50)],
    "ECB_DFR": [(date(2021, 10, 1), -0.50), (date(2022, 7, 27), 0.00), (date(2022, 9, 14), 0.75),
                (date(2022, 11, 2), 1.50), (date(2022, 12, 21), 2.00), (date(2023, 2, 8), 2.50),
                (date(2023, 3, 22), 3.00), (date(2023, 5, 10), 3.25), (date(2023, 6, 21), 3.50),
                (date(2023, 8, 2), 3.75), (date(2023, 9, 20), 4.00), (date(2024, 6, 12), 3.75),
                (date(2024, 9, 18), 3.50), (date(2024, 10, 23), 3.25), (date(2024, 12, 18), 3.00),
                (date(2025, 2, 5), 2.75), (date(2025, 3, 12), 2.50), (date(2025, 4, 23), 2.25),
                (date(2025, 6, 11), 2.00)],
    "CNB_REPO": [(date(2021, 10, 1), 1.50), (date(2021, 11, 4), 2.75), (date(2021, 12, 23), 3.75),
                 (date(2022, 2, 3), 4.50), (date(2022, 3, 31), 5.00), (date(2022, 5, 5), 5.75),
                 (date(2022, 6, 22), 7.00), (date(2023, 12, 21), 6.75), (date(2024, 2, 8), 6.25),
                 (date(2024, 3, 21), 5.75), (date(2024, 5, 3), 5.25), (date(2024, 6, 27), 4.75),
                 (date(2024, 8, 1), 4.50), (date(2024, 9, 26), 4.25), (date(2024, 11, 7), 4.00),
                 (date(2025, 2, 6), 3.75), (date(2025, 5, 7), 3.50), (date(2026, 9, 24), 3.25)],
}

LAST_MONTH = date(2026, 9, 1)
LAST_QUARTER = date(2026, 4, 1)


def observations() -> list[ObservationRecord]:
    out: list[ObservationRecord] = []
    for ind, (knots, noise, release_day) in MONTHLY_KNOTS.items():
        periods = _month_range(date(2021, 10, 1), LAST_MONTH)
        for p, v in zip(periods, _interp(periods, knots, noise, ind), strict=True):
            out.append(ObservationRecord(ind, p, v, _add_months(p, 1, release_day)))
    for ind, (knots, noise, release_day) in QUARTERLY_KNOTS.items():
        periods = _quarter_range(date(2021, 10, 1), LAST_QUARTER)
        for p, v in zip(periods, _interp(periods, knots, noise, ind), strict=True):
            out.append(ObservationRecord(ind, p, v, _add_months(p, 3, release_day)))
    for ind, steps in POLICY_STEPS.items():
        for d, v in steps:
            if d <= AS_OF:
                out.append(ObservationRecord(ind, d, v, d))
    # Pinned: the September US CPI print released on 16 Oct 2026 drives the demo rates rally.
    for o in out:
        if o.indicator_id == "US_CPI" and o.period == LAST_MONTH:
            o.released_at = date(2026, 10, 16)
    return out


def latest(obs: list[ObservationRecord], indicator_id: str) -> ObservationRecord:
    return max((o for o in obs if o.indicator_id == indicator_id), key=lambda o: o.period)
