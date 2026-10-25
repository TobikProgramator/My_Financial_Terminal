"""Real-data adapters, tested against responses recorded from the live APIs (tests/fixtures).

The suite never calls the network. Each test checks what the provider really returns: units, missing
values, calendars, and the honesty rules for mixing real and simulated data.
"""

from datetime import date
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select

from app import models as m
from app.ingestion.pipeline import run_provider
from app.providers.base import ProviderError
from app.providers.coingecko import CoinGeckoProvider, parse_market_chart
from app.providers.ecb import ECBProvider, parse_csv, step_changes
from app.providers.eurostat import parse_jsonstat, parse_period
from app.providers.treasury import TreasuryProvider
from app.providers.treasury import parse_csv as parse_ust

FIX = Path(__file__).parent / "fixtures"


def fixture(name: str) -> str:
    return (FIX / name).read_text()


def mock_client(routes: dict[str, str | int]) -> httpx.Client:
    def handler(req: httpx.Request) -> httpx.Response:
        for needle, body in routes.items():
            if needle in str(req.url):
                return httpx.Response(body) if isinstance(body, int) else httpx.Response(200, text=body)
        return httpx.Response(404)
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_ecb_csv_and_policy_rate_steps():
    usd = parse_csv(fixture("ecb_usd.csv"))
    assert usd[-1] == (date(2026, 10, 23), 1.1193)
    dfr = step_changes(parse_csv(fixture("ecb_dfr.csv")))
    # a daily policy-rate series collapses to the dates it changed
    assert all(a[1] != b[1] for a, b in zip(dfr, dfr[1:], strict=False))
    assert dfr[-1][1] == 2.5


def test_ecb_provider_derives_usdjpy_only_where_both_rates_exist():
    p = ECBProvider(date(2026, 10, 19), client=mock_client({
        "D.USD.EUR": fixture("ecb_usd.csv"), "D.JPY.EUR": fixture("ecb_jpy.csv"), "DFR": fixture("ecb_dfr.csv"),
        "MIR/M.CZ": fixture("ecb_cz_mortgage.csv")}))
    p.limiter.min_interval = 0
    b = p.fetch()
    usd = {x.date: x.close for x in b.bars if x.instrument_id == "EURUSD"}
    jpy = {x.date: x.close for x in b.bars if x.instrument_id == "USDJPY"}
    assert set(jpy) <= set(usd) and len(jpy) == len(usd)
    jpy_per_eur = dict(parse_csv(fixture("ecb_jpy.csv")))
    d = max(jpy)
    assert jpy[d] == round(jpy_per_eur[d] / usd[d], 4)
    assert {o.indicator_id for o in b.observations} == {"ECB_DFR", "CZ_MORTGAGE"}
    mortgage = sorted((o.period, o.value) for o in b.observations if o.indicator_id == "CZ_MORTGAGE")
    assert mortgage[-1] == (date(2026, 8, 1), 4.94) and [i.id for i in b.indicators] == ["CZ_MORTGAGE"]


def test_treasury_parses_tenors_in_percent():
    bars = parse_ust(fixture("ust.csv"))
    us10 = [b for b in bars if b.instrument_id == "US10Y"]
    assert us10 and all(0 < b.close < 20 for b in us10)  # percent, not decimals or bp
    assert max(b.date for b in us10) == date(2026, 10, 23)
    with pytest.raises(ProviderError):
        parse_ust("garbage\n1,2")


def test_coingecko_keeps_daily_snapshots_and_drops_the_intraday_point():
    import json

    bars = parse_market_chart("BTC", json.loads(fixture("cg_btc.json")))
    assert [b.date for b in bars] == sorted({b.date for b in bars})
    assert len(bars) == 4  # 4 midnight snapshots; the trailing "now" point is excluded
    assert all(b.open is None and b.high is None and b.volume and b.volume > 0 for b in bars)


def test_coingecko_rate_limit_is_reported_not_swallowed():
    p = CoinGeckoProvider(client=mock_client({"coingecko": 429}))
    p.limiter.min_interval = 0
    with pytest.raises(ProviderError, match="rate limited"):
        p.fetch()


def test_eurostat_jsonstat_periods_and_missing_values():
    import json

    rows = parse_jsonstat(json.loads(fixture("eurostat_gdp.json")))
    assert rows and all(isinstance(v, float) for _, v in rows)
    assert parse_period("2026-Q2") == date(2026, 4, 1) and parse_period("2026-09") == date(2026, 9, 1)
    payload = {"id": ["geo", "time"], "size": [1, 2], "value": {"1": 2.0},
               "dimension": {"time": {"category": {"index": {"2026-01": 0, "2026-02": 1}}}}}
    assert parse_jsonstat(payload) == [(date(2026, 2, 1), 2.0)]  # missing January omitted, not zero


def test_real_series_replaces_simulated_and_simulated_items_stop_borrowing_its_numbers(client, session):
    p = TreasuryProvider([2026], client=mock_client({"treasury.gov": fixture("ust.csv")}))
    p.limiter.min_interval = 0
    run = run_provider(session, p, today=date(2026, 10, 24))
    assert run.status == "ok"
    from app.services.series import cache

    cache.invalidate()
    src = {b.source_id for b in session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "US10Y"))}
    assert src == {"ust"}  # one series never mixes sources
    d = client.get("/api/instruments/US10Y").json()
    assert d["provenance"]["is_demo"] is False and d["provenance"]["source_id"] == "ust"
    assert d["provenance"]["real_source"] is None
    meta = client.get("/api/meta").json()
    assert meta["mode"] == "mixed" and "ust" in meta["real_sources"]
    # simulated news facts that point at US10Y are withheld, with the reason
    withheld = 0
    for item in client.get("/api/news").json()["items"]:
        full = client.get(f"/api/news/{item['id']}").json()
        for f in full["facts"]:
            if f.get("spec", {}).get("instrument") == "US10Y":
                assert f["status"] == "unavailable" and "simulated item" in f["text"]
                withheld += 1
    assert withheld >= 1


def test_failed_real_provider_is_visible_on_the_series_it_covers(client, session, monkeypatch):
    monkeypatch.setenv("ENABLE_COINGECKO", "true")
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        p = CoinGeckoProvider(client=mock_client({"coingecko": 503}))
        p.limiter.min_interval = 0
        assert run_provider(session, p).status == "failed"
        d = client.get("/api/instruments/ETH").json()
        assert d["provenance"]["is_demo"] is True  # simulated data kept...
        rs = d["provenance"]["real_source"]
        assert rs["status"] == "failed" and rs["source_id"] == "coingecko" and "503" in rs["error"]  # ...and said so
        assert any(e["source_id"] == "coingecko" for e in client.get("/api/meta").json()["provider_errors"])
    finally:
        get_settings.cache_clear()


def test_simulated_events_withhold_values_once_their_indicator_is_real(client, session):
    import json

    from app.providers.base import Provider, ProviderBundle
    from app.providers.eurostat import EUROSTAT_SOURCE, SERIES

    rows = parse_jsonstat(json.loads(fixture("eurostat_gdp.json")))

    class OneSeries(Provider):
        source = EUROSTAT_SOURCE

        def fetch(self):
            from app.providers.base import ObservationRecord
            return ProviderBundle(indicators=[SERIES["CZ_GDP"][2]],
                                  observations=[ObservationRecord("CZ_GDP", d, v) for d, v in rows])

    assert run_provider(session, OneSeries()).status == "ok"
    ind = client.get("/api/indicators/CZ_GDP").json()
    assert ind["provenance"]["source_id"] == "eurostat" and ind["latest"]["value"] == rows[-1][1]
    linked = [e for e in ind["events"] if e["source_id"] == "demo"]
    assert linked, "demo calendar should reference CZ_GDP"
    assert all(e["values_withheld"] and e["actual"] is None and e["previous"] is None for e in linked)


def test_beta_is_withheld_between_real_and_simulated_series(client, session):
    from app.providers.base import BarRecord, Provider, ProviderBundle, SourceInfo

    real = SourceInfo(id="test_real", name="Test real source", kind="official", is_demo=False, freshness="eod")
    demo = client.get("/api/instruments/ASML/history?range=MAX").json()["bars"]

    class RealASML(Provider):
        source = real

        def fetch(self):
            return ProviderBundle(bars=[BarRecord("ASML", date.fromisoformat(b["t"]), b["c"]) for b in demo])

    assert client.get("/api/instruments/ASML").json()["stats"].get("beta_1y") is not None  # both simulated
    assert run_provider(session, RealASML(), today=date(2026, 10, 24)).status == "ok"
    from app.services.series import cache

    cache.invalidate()
    st = client.get("/api/instruments/ASML").json()["stats"]
    assert "beta_1y" not in st and "simulated" in st["beta_withheld"]


def test_a_one_day_short_window_still_counts_as_one_year():
    import numpy as np

    from app.services import analytics as an

    days = [date.fromordinal(date(2025, 10, 25).toordinal() + i) for i in range(365)]  # 365 daily points
    vals = np.linspace(100.0, 110.0, len(days))
    assert an.period_change(days, vals, "price", "1Y") is not None
    assert an.period_change(days, vals, "price", "3Y") is None  # two years short: still missing
