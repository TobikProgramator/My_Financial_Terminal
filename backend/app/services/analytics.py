"""Pure analytics on price/yield series. No database access; easy to unit-test.

Conventions
-----------
* Price instruments: returns are simple percentage returns of the close.
* Yield instruments: "returns" are changes in basis points - a percentage change of a yield
  (e.g. 2% -> 3% = "+50%") is not a meaningful investment return and is never reported.
* Annualisation uses 252 periods for weekday calendars and 365 for 7-day (crypto) calendars.
"""

from __future__ import annotations

import bisect
import math
from datetime import date, timedelta

import numpy as np

RANGES = ("1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX")
PERFORMANCE_PERIODS = ("1D", "1W", "1M", "3M", "YTD", "1Y", "3Y")


def _sub_months(d: date, months: int) -> date:
    y, mth = d.year, d.month - months
    while mth <= 0:
        y, mth = y - 1, mth + 12
    day = min(d.day, [31, 29 if y % 4 == 0 and (y % 100 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30,
                      31, 30, 31][mth - 1])
    return date(y, mth, day)


def range_start(range_key: str, as_of: date, first: date) -> date:
    """Calendar start date for a range ending at ``as_of``."""
    key = range_key.upper()
    if key == "1D":
        return as_of - timedelta(days=1)
    if key == "1W":
        return as_of - timedelta(days=7)
    if key == "YTD":
        return date(as_of.year - 1, 12, 31)
    if key == "MAX":
        return first
    months = {"1M": 1, "3M": 3, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60}.get(key)
    if months is None:
        raise ValueError(f"Unknown range {range_key!r}")
    return _sub_months(as_of, months)


def index_at_or_before(dates: list[date], d: date) -> int | None:
    i = bisect.bisect_right(dates, d) - 1
    return i if i >= 0 else None


def change(values: np.ndarray, i0: int, i1: int, quote_type: str) -> float | None:
    a, b = values[i0], values[i1]
    if not (math.isfinite(a) and math.isfinite(b)):
        return None
    if quote_type == "yield":
        return round(float((b - a) * 100.0), 2)  # basis points
    if a == 0:
        return None
    return float(b / a - 1.0)


def period_change(dates: list[date], values: np.ndarray, quote_type: str, range_key: str) -> float | None:
    if len(dates) < 2:
        return None
    as_of = dates[-1]
    if range_key == "1D":
        return change(values, len(values) - 2, len(values) - 1, quote_type)
    start = range_start(range_key, as_of, dates[0])
    i0 = index_at_or_before(dates, start)
    if i0 is None:  # history too short for this period -> report missing, not a partial figure
        return None
    return change(values, i0, len(values) - 1, quote_type)


def performance(dates: list[date], values: np.ndarray, quote_type: str,
                periods: tuple[str, ...] = PERFORMANCE_PERIODS) -> dict[str, float | None]:
    return {p: period_change(dates, values, quote_type, p) for p in periods}


def periods_per_year(calendar: str) -> int:
    return 365 if calendar == "daily" else 252


def daily_changes(values: np.ndarray, quote_type: str) -> np.ndarray:
    if len(values) < 2:
        return np.array([])
    if quote_type == "yield":
        return np.diff(values) * 100.0
    return np.diff(np.log(values))


def volatility(values: np.ndarray, quote_type: str, calendar: str, window: int | None = None) -> float | None:
    """Annualised volatility (decimal for prices, bp for yields)."""
    v = values[-(window + 1):] if window else values
    r = daily_changes(v, quote_type)
    if len(r) < 10:
        return None
    return float(np.std(r, ddof=1) * math.sqrt(periods_per_year(calendar)))


def max_drawdown(values: np.ndarray) -> tuple[float | None, int | None, int | None]:
    """Largest peak-to-trough decline (negative decimal) with peak and trough indices."""
    if len(values) < 2:
        return None, None, None
    peaks = np.maximum.accumulate(values)
    dd = values / peaks - 1.0
    trough = int(np.argmin(dd))
    peak = int(np.argmax(values[: trough + 1])) if trough > 0 else 0
    return float(dd[trough]), peak, trough


def zscore_last(values: np.ndarray, quote_type: str, lookback: int = 60, at: int | None = None) -> float | None:
    """How unusual the move on day ``at`` (default: last) is versus the preceding ``lookback`` days."""
    r = daily_changes(values, quote_type)
    idx = (len(r) - 1) if at is None else at - 1
    if idx < lookback:
        return None
    hist = r[idx - lookback: idx]
    sd = float(np.std(hist, ddof=1))
    if sd == 0:
        return None
    return float(r[idx] / sd)


def align(series: dict[str, tuple[list[date], np.ndarray, str]], start: date, end: date,
          ) -> tuple[list[date], dict[str, np.ndarray], dict[str, int]]:
    """Align series on a common calendar between start and end.

    The calendar is the union of trading dates of the *weekday* instruments when any are present
    (so a 7-day crypto series is sampled on equity trading days), else the union of all dates.
    Gaps are forward-filled from the last known value; the number of filled points per series is
    returned so the UI can disclose it. Points before a series' first observation stay NaN.
    """
    def in_window(ds: list[date]) -> list[date]:
        return [d for d in ds if start <= d <= end]

    weekday_sets = [set(in_window(ds)) for ds, _, cal in series.values() if cal == "weekdays"]
    if weekday_sets:
        calendar = sorted(set().union(*weekday_sets))
    else:
        calendar = sorted(set().union(*(set(in_window(ds)) for ds, _, _ in series.values())))
    out: dict[str, np.ndarray] = {}
    filled: dict[str, int] = {}
    for key, (ds, vals, _cal) in series.items():
        lookup = dict(zip(ds, vals, strict=True))
        arr = np.full(len(calendar), np.nan)
        n_fill = 0
        last = None
        # seed with the last value on/before start so the window opens with a value
        i0 = index_at_or_before(ds, calendar[0]) if calendar else None
        if i0 is not None:
            last = vals[i0]
        for j, d in enumerate(calendar):
            if d in lookup:
                last = lookup[d]
                arr[j] = last
            elif last is not None:
                arr[j] = last
                n_fill += 1
        out[key] = arr
        filled[key] = n_fill
    return calendar, out, filled


def correlation_matrix(changes: dict[str, np.ndarray]) -> dict[str, dict[str, float | None]]:
    keys = list(changes)
    out: dict[str, dict[str, float | None]] = {k: {} for k in keys}
    for a in keys:
        for b in keys:
            x, y = changes[a], changes[b]
            mask = np.isfinite(x) & np.isfinite(y)
            if mask.sum() < 20:
                out[a][b] = None
                continue
            c = np.corrcoef(x[mask], y[mask])[0, 1]
            out[a][b] = None if not math.isfinite(c) else round(float(c), 3)
    return out


def beta(asset: np.ndarray, bench: np.ndarray) -> float | None:
    mask = np.isfinite(asset) & np.isfinite(bench)
    if mask.sum() < 30:
        return None
    var = float(np.var(bench[mask], ddof=1))
    if var == 0:
        return None
    return float(np.cov(asset[mask], bench[mask], ddof=1)[0, 1] / var)
