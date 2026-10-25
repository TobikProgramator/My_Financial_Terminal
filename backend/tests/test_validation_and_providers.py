from datetime import date

import httpx
from sqlalchemy import func, select

from app import models as m
from app.ingestion.pipeline import run_provider
from app.ingestion.validation import ValidationReport, validate_bars
from app.providers.base import BarRecord
from app.providers.cnb import CNBFxProvider, parse_daily_file, parse_year_file

YEAR_FIXTURE = """Date|1 AUD|1 EUR|100 JPY|1 USD
02.01.2026|15.001|24.950|14.812|23.120
05.01.2026|15.020|24.905|14.790|23.050
Date|1 EUR|1 USD
06.01.2026|24.880|23.010
"""
DAILY_FIXTURE = """23.10.2026 #206
Country|Currency|Amount|Code|Rate
EMU|euro|1|EUR|24,320
Japan|yen|100|JPY|13,712
"""


def test_validation_rejects_bad_rows():
    rep = ValidationReport()
    qt = {"A": "price", "Y": "yield"}
    bars = [
        BarRecord("A", date(2026, 1, 2), 10.0),
        BarRecord("A", date(2026, 1, 2), 10.0),  # duplicate
        BarRecord("A", date(2026, 1, 5), -1.0),  # non-positive price
        BarRecord("Y", date(2026, 1, 5), -0.3),  # negative yield is fine
        BarRecord("A", date(2030, 1, 1), 10.0),  # future
        BarRecord("A", date(2026, 1, 6), float("nan")),
        BarRecord("A", date(2026, 1, 7), 10.0, high=9.0, low=11.0),
        BarRecord("Z", date(2026, 1, 7), 10.0),  # unknown instrument
    ]
    ok = validate_bars(bars, qt, date(2026, 10, 24), rep)
    assert len(ok) == 2 and rep.rejected == 6
    assert set(rep.reasons) == {"duplicate", "non_positive_price", "future_date", "non_finite", "high_below_low",
                                "unknown_instrument"}


def test_cnb_parsers_handle_amounts_and_reissued_headers():
    s = parse_year_file(YEAR_FIXTURE)
    assert s["EUR"][-1] == (date(2026, 1, 6), 24.88)
    assert abs(s["JPY"][0][1] - 0.14812) < 1e-9  # per 1 unit, not per 100
    d, rates = parse_daily_file(DAILY_FIXTURE)
    assert d == date(2026, 10, 23) and rates["EUR"] == 24.32 and abs(rates["JPY"] - 0.13712) < 1e-9


def _client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_failed_live_provider_keeps_demo_data(session):
    before = session.scalar(select(func.count()).select_from(m.PriceBar).where(m.PriceBar.instrument_id == "EURCZK"))
    provider = CNBFxProvider([2026], client=_client(lambda req: httpx.Response(503)))
    provider.limiter.min_interval = 0
    run = run_provider(session, provider)
    assert run.status == "failed"
    after = session.scalar(select(func.count()).select_from(m.PriceBar).where(m.PriceBar.instrument_id == "EURCZK"))
    assert before == after > 1000
    assert session.get(m.Instrument, "EURCZK").source_id == "demo"
    assert session.get(m.DataSource, "cnb").last_error


def test_successful_live_provider_replaces_series_with_provenance(session):
    provider = CNBFxProvider([2026], client=_client(lambda req: httpx.Response(200, text=YEAR_FIXTURE)))
    provider.limiter.min_interval = 0
    try:
        run = run_provider(session, provider, today=date(2026, 10, 24))
        assert run.status == "ok"
        rows = session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "EURCZK")).all()
        assert len(rows) == 3 and {r.source_id for r in rows} == {"cnb"}
        assert session.get(m.Instrument, "EURCZK").source_id == "cnb"
    finally:
        # restore demo dataset for the other tests
        from app.config import get_settings
        from app.ingestion.pipeline import seed
        seed(session, get_settings())


def test_staleness_flags_old_live_data_but_never_demo_data():
    from datetime import date

    from app import models as m
    from app.services.market import provenance, staleness

    live = m.DataSource(id="cnb_fx", name="CNB", kind="official", is_demo=False, freshness="eod")
    demo = m.DataSource(id="demo", name="Demo", kind="demo", is_demo=True, freshness="eod")
    today = date(2026, 10, 30)
    assert staleness(live, date(2026, 10, 28), today) == {"age_days": 2, "stale": False}
    assert staleness(live, date(2026, 10, 23), today) == {"age_days": 7, "stale": True}
    assert staleness(demo, date(2026, 1, 1), today)["stale"] is False  # simulated: labelled, never "stale"
    assert staleness(None, date(2026, 10, 23), today) == {"age_days": None, "stale": False}
    p = provenance(live, date(2026, 10, 23), today)
    assert p["update_frequency"] == "End of day" and p["stale"] is True and p["retrieved_at"] is None
    periodic = m.DataSource(id="x", name="x", kind="official", is_demo=False, freshness="periodic")
    assert staleness(periodic, date(2026, 9, 20), today)["stale"] is False  # 40 days < 45


def test_periodic_staleness_follows_the_series_frequency():
    from datetime import date

    from app import models as m
    from app.services.market import staleness

    src = m.DataSource(id="eurostat", name="Eurostat", kind="official", is_demo=False, freshness="periodic")
    today = date(2026, 10, 24)
    assert staleness(src, date(2026, 4, 1), today, "Q")["stale"] is False  # Q2 figure; Q3 not due yet
    assert staleness(src, date(2026, 1, 1), today, "Q")["stale"] is True  # a quarter behind
    assert staleness(src, date(2026, 8, 1), today, "M")["stale"] is False
    assert staleness(src, date(2026, 5, 1), today, "M")["stale"] is True


def test_policy_rate_step_series_age_from_last_confirmation():
    from datetime import date, datetime

    from app import models as m
    from app.services.market import staleness

    src = m.DataSource(id="ecb", name="ECB", kind="official", is_demo=False, freshness="eod",
                       last_success_at=datetime(2026, 10, 24, 19, 0))
    assert staleness(src, date(2026, 9, 16), date(2026, 10, 25), "D") == {"age_days": 1, "stale": False}
    src.last_success_at = datetime(2026, 10, 1)
    assert staleness(src, date(2026, 9, 16), date(2026, 10, 25), "D")["stale"] is True
