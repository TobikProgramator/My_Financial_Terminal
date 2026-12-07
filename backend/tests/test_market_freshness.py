"""The date the market data is labelled with, and whether it is stale."""

from datetime import date, timedelta

import numpy as np

from app import models as m
from app.services.market import freshness_of
from app.services.series import Series

TODAY = date(2026, 12, 7)
REAL = {"real": m.DataSource(id="real", name="Real", kind="official", is_demo=False),
        "demo": m.DataSource(id="demo", name="Demo", kind="demo", is_demo=True)}


def series(iid: str, last: date, source: str = "real") -> Series:
    dates = [last - timedelta(days=1), last]
    z = np.zeros(2)
    return Series(iid, dates, np.array([1.0, 1.0]), z, z, z, z, source)


def test_one_fresh_series_does_not_make_stale_prices_look_current():
    # a month without refreshes: only the exchange rates have a December close
    data = [series(f"S{i}", date(2026, 11, 6)) for i in range(30)] + \
        [series(f"FX{i}", date(2026, 12, 7)) for i in range(4)]
    f = freshness_of(data, REAL, TODAY)
    assert f["as_of"] == date(2026, 11, 6)
    assert f["age_days"] == 31
    assert f["stale"] is True


def test_current_data_with_a_few_lagging_publishers_is_current():
    # oil and FRED indices publish a few days late; most prices are from today
    data = [series(f"S{i}", date(2026, 12, 7)) for i in range(20)] + \
        [series(f"L{i}", date(2026, 12, 1)) for i in range(6)]
    f = freshness_of(data, REAL, TODAY)
    assert f["as_of"] == date(2026, 12, 7)
    assert f["stale"] is False


def test_at_least_half_the_prices_have_reached_the_date():
    data = [series("A", date(2026, 12, 3)), series("B", date(2026, 12, 4)),
            series("C", date(2026, 12, 7)), series("D", date(2026, 12, 7))]
    assert freshness_of(data, REAL, TODAY)["as_of"] == date(2026, 12, 4)


def test_simulated_data_is_never_stale():
    data = [series("S", date(2026, 10, 23), source="demo")]
    f = freshness_of(data, REAL, TODAY)
    assert f["as_of"] == date(2026, 10, 23) and f["stale"] is False


def test_no_data():
    assert freshness_of([], REAL, TODAY) == {"as_of": None, "age_days": None, "stale": False}
