from datetime import date, timedelta

import numpy as np
import pytest

from app.services import analytics as an


def _weekdays(start: date, n: int) -> list[date]:
    out, d = [], start
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d += timedelta(days=1)
    return out


def test_yield_changes_are_reported_in_basis_points_not_percent():
    dates = _weekdays(date(2026, 1, 1), 30)
    yields = np.linspace(2.0, 3.0, 30)
    assert an.period_change(dates, yields, "yield", "1D") == pytest.approx((3.0 - yields[-2]) * 100, abs=0.01)
    # 2% -> 3% must be +100 bp, never "+50%"
    assert an.change(yields, 0, 29, "yield") == pytest.approx(100.0)


def test_price_period_change_and_missing_history():
    dates = _weekdays(date(2026, 1, 1), 60)
    prices = np.linspace(100, 110, 60)
    assert an.period_change(dates, prices, "price", "1D") == pytest.approx(110 / prices[-2] - 1)
    # 1Y requested on ~3 months of data -> missing, not a partial figure
    assert an.period_change(dates, prices, "price", "1Y") is None


def test_range_start_handles_ytd_and_month_ends():
    assert an.range_start("YTD", date(2026, 10, 23), date(2020, 1, 1)) == date(2025, 12, 31)
    assert an.range_start("1M", date(2026, 3, 31), date(2020, 1, 1)) == date(2026, 2, 28)
    with pytest.raises(ValueError):
        an.range_start("2Q", date(2026, 1, 1), date(2020, 1, 1))


def test_max_drawdown():
    dd, peak, trough = an.max_drawdown(np.array([100, 120, 90, 130, 117.0]))
    assert dd == pytest.approx(90 / 120 - 1)
    assert (peak, trough) == (1, 2)


def test_align_samples_crypto_on_weekday_calendar_and_forward_fills():
    wk = _weekdays(date(2026, 3, 2), 10)  # Mon..Fri x2
    daily = [date(2026, 3, 2) + timedelta(days=i) for i in range(14)]
    eq = np.arange(10, dtype=float) + 100
    cr = np.arange(14, dtype=float) + 1
    # remove one equity day to force a gap
    wk_gap = wk[:3] + wk[4:]
    eq_gap = np.delete(eq, 3)
    cal, aligned, filled = an.align({"EQ": (wk_gap, eq_gap, "weekdays"), "CR": (daily, cr, "daily")},
                                    wk[0], wk[-1])
    assert all(d.weekday() < 5 for d in cal)
    assert len(cal) == 9  # union of weekday-instrument dates
    assert filled["EQ"] == 0 and filled["CR"] == 0
    # Monday crypto value reflects the weekend (sampled on Monday's date)
    monday = cal.index(date(2026, 3, 9))
    assert aligned["CR"][monday] == cr[daily.index(date(2026, 3, 9))]


def test_zscore_flags_outlier():
    rng = np.random.default_rng(1)
    r = rng.normal(0, 0.01, 100)
    r[-1] = 0.08
    prices = 100 * np.exp(np.cumsum(np.concatenate([[0], r])))
    assert an.zscore_last(prices, "price") > 5
