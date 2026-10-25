"""FRED, CNB repo, Bundesbank, ČSÚ, central-bank press releases and Alpha Vantage, against recorded responses."""

import json
from datetime import date
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select

from app import models as m
from app.ingestion.pipeline import run_provider
from app.providers.alphavantage import (
    AlphaVantageProvider,
    BudgetExhausted,
    UsageLedger,
    adjust_for_splits,
    check_payload,
    parse_daily,
    parse_splits,
    refresh_order,
)
from app.providers.base import BarRecord, ProviderError
from app.providers.bundesbank import parse_csv as parse_bbk
from app.providers.cnb import parse_repo_history
from app.providers.czso import parse_cpi
from app.providers.fred import FredMacroProvider, parse_csv, transform
from app.providers.press import FEEDS, PressReleaseProvider, parse_feed

FIX = Path(__file__).parent / "fixtures"


def fx(name: str) -> str:
    return (FIX / name).read_text()


def client_for(routes: dict) -> httpx.Client:
    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        for needle, body in routes.items():
            if needle in url:
                if isinstance(body, int):
                    return httpx.Response(body)
                return httpx.Response(200, text=body(req) if callable(body) else body)
        return httpx.Response(404)
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_fred_csv_missing_points_and_transforms():
    rows = parse_csv(fx("fred_cpiaucns.csv"), "CPIAUCNS")
    yoy = dict(transform(rows, "yoy"))
    by = dict(rows)
    d = max(yoy)
    assert abs(yoy[d] - (by[d] / by[date(d.year - 1, d.month, 1)] - 1) * 100) < 1e-9
    assert parse_csv("observation_date,X\n2026-01-01,.\n2026-02-01,1.5\n", "X") == [(date(2026, 2, 1), 1.5)]
    steps = transform(parse_csv(fx("fred_dfedtaru.csv"), "DFEDTARU"), "steps")
    assert all(a[1] != b[1] for a, b in zip(steps, steps[1:], strict=False))
    assert transform([(date(2026, 1, 1), 100.0), (date(2026, 2, 1), 103.0)], "diff") == [(date(2026, 2, 1), 3.0)]
    with pytest.raises(ProviderError):
        parse_csv("<html>busy</html>", "UNRATE")


def test_fred_macro_provider_builds_every_indicator_from_its_series():
    series = {"CPIAUCNS": fx("fred_cpiaucns.csv")}

    def body(req):
        sid = req.url.params["id"]
        if sid in series:
            return series[sid]
        return f"observation_date,{sid}\n2025-07-01,4.1\n2025-10-01,4.2\n2026-01-01,4.3\n"

    p = FredMacroProvider(date(2025, 7, 1), client=client_for({"fredgraph": body}))
    p.limiter.min_interval = 0
    b = p.fetch()
    ids = {o.indicator_id for o in b.observations}
    assert ids == {"US_CPI", "US_UNRATE", "US_NFP", "US_GDP", "FED_FUNDS"}
    assert {i.id for i in b.indicators} == ids
    cpi = [o for o in b.observations if o.indicator_id == "US_CPI"]
    assert cpi and all(o.period >= date(2025, 7, 1) for o in cpi)


def test_cnb_repo_bundesbank_and_czso_parsers():
    repo = parse_repo_history(fx("cnb_repo.txt"))
    assert repo[0][0] == date(1995, 12, 8) and all(0 <= v < 100 for _, v in repo)
    de = parse_bbk(fx("bbk_de10y.csv"))
    assert de and all(0 < v < 10 for _, v in de)  # percent
    cpi = parse_cpi(json.loads(fx("czso_cpi.json")))
    assert len(cpi) == 12 and cpi[-1] == (date(2026, 9, 1), 2.5)  # index 102.5 (same month last year = 100)


def test_press_feeds_parse_to_linked_utc_items_without_invented_content():
    items = parse_feed(fx("rss_ecb.xml"), FEEDS[0]) + parse_feed(fx("rss_fed.xml"), FEEDS[1]) + \
        parse_feed(fx("rss_cnb.xml"), FEEDS[2])
    assert {i.source_label for i in items} == {"European Central Bank", "Federal Reserve Board", "Czech National Bank"}
    assert all(i.url and i.url.startswith("http") and "europa.eu//" not in i.url for i in items)
    assert all(not i.facts and not i.interpretations and i.analysis is None for i in items)
    assert all(i.summary != i.headline for i in items)
    with pytest.raises(ProviderError):
        parse_feed("not xml", FEEDS[0])


def test_press_provider_survives_one_feed_down_and_is_shown_as_real_news(client, session):
    p = PressReleaseProvider(client=client_for({"ecb.europa.eu": fx("rss_ecb.xml"), "federalreserve": 503,
                                                "cnb.cz": fx("rss_cnb.xml")}))
    p.limiter.min_interval = 0
    run = run_provider(session, p)
    assert run.status == "partial" and "Federal Reserve" in run.message  # the failing feed is disclosed
    news = client.get("/api/news").json()["items"]
    real = [n for n in news if n["provenance"]["source_id"] == "cb_press"]
    assert real and all(not n["provenance"]["is_demo"] and n["url"] for n in real)
    full = client.get(f"/api/news/{real[0]['id']}").json()
    assert full["facts"] == [] and full["analysis"] is None


def test_alpha_vantage_parsing_split_adjustment_and_overview():
    bars = parse_daily("IBM", json.loads(fx("av_daily_ibm.json")))
    assert bars == sorted(bars, key=lambda b: b.date) and bars[-1].date == date(2026, 10, 23)
    splits = parse_splits(json.loads(fx("av_splits_ibm.json")))
    assert splits[-1] == (date(2021, 11, 4), 1.046)
    adj = adjust_for_splits([BarRecord("X", date(2024, 6, 7), 1200.0, volume=10.0),
                             BarRecord("X", date(2024, 6, 10), 121.0, volume=100.0)], [(date(2024, 6, 10), 10.0)])
    assert adj[0].close == 120.0 and adj[0].volume == 100.0 and adj[1].close == 121.0  # no fake 90% drop
    with pytest.raises(BudgetExhausted):
        check_payload(json.loads(fx("av_demo_refusal.json")), "daily")


def test_alpha_vantage_fallback_budget_merge_and_no_simulated_fundamentals(client, session, tmp_path):
    daily, splits = fx("av_daily_ibm.json"), fx("av_splits_ibm.json")

    def body(req):
        assert req.url.params.get("outputsize") in (None, "compact")  # "full" is premium on the free tier
        return {"TIME_SERIES_DAILY": daily, "SPLITS": splits}[req.url.params["function"]]

    ledger = UsageLedger(tmp_path / "usage.json", limit=3)  # room for one instrument (2 calls), not two
    p = AlphaVantageProvider("test-key", ledger, ["JPM", "XOM"], date(2021, 1, 1), {"JPM": "USD", "XOM": "USD"},
                             client=client_for({"alphavantage": body}), symbols={"JPM": "IBM", "XOM": "IBM"},
                             simulated_profile_ids={"JPM", "XOM"})
    p.limiter.min_interval = 0
    run = run_provider(session, p, today=date(2026, 10, 24))
    assert ledger.used_today() == 2
    assert run.status == "partial" and "stopped after JPM" in run.message  # budget reached: said so in the log
    src = {b.source_id for b in session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "JPM"))}
    assert src == {"alphavantage"}
    xom = session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "XOM"))
    assert {b.source_id for b in xom} == {"demo"}  # out of budget: stays simulated until the next run
    from app.services.series import cache

    cache.invalidate()
    d = client.get("/api/instruments/JPM").json()
    assert d["fundamentals"]["pe_ttm"] is None and "eps_ttm" not in d["profile"]  # simulated EPS removed
    assert refresh_order(["A", "B"], {"A": None, "B": None}) == ["A", "B"]


def test_sec_fundamentals_ttm_shares_and_unknown_dividends():
    from app.providers.sec import parse_company_facts, ttm

    prof = parse_company_facts(json.loads(fx("sec_nvda.json")))
    assert prof["fundamentals_source"].startswith("SEC EDGAR") and prof["shares_out_bn"] > 1
    assert prof["eps_ttm"] > 0 and prof["revenue_ttm_bn"] > 0 and 0 < prof["net_margin"] < 1
    # TTM = last fiscal year + current YTD - prior-year YTD, for any fiscal calendar
    units = [
        {"start": "2025-01-27", "end": "2026-01-25", "val": 4.9, "filed": "2026-02-25"},   # FY
        {"start": "2026-01-26", "end": "2026-07-26", "val": 4.85, "filed": "2026-08-26"},  # YTD (2 quarters)
        {"start": "2025-01-27", "end": "2025-07-27", "val": 2.0, "filed": "2025-08-27"},   # prior-year YTD
    ]
    assert ttm(units) == (4.9 + 4.85 - 2.0, date(2026, 7, 26))
    no_div = json.loads(fx("sec_nvda.json"))
    del no_div["facts"]["us-gaap"]["CommonStockDividendsPerShareDeclared"]
    assert "dps" not in parse_company_facts(no_div)  # missing tag = unknown, never zero


def test_sec_attaches_fundamentals_only_to_real_priced_instruments():
    from app.providers.sec import SECFundamentalsProvider

    p = SECFundamentalsProvider({"NVDA"}, client=client_for({"CIK0001045810": fx("sec_nvda.json")}))
    p.limiter.min_interval = 0
    b = p.fetch()
    assert set(b.profile_updates) == {"NVDA"} and "next_earnings" in b.profile_removals["NVDA"]


def test_pse_price_list_parsing_and_day_by_day_merge(client, session):
    import io
    import zipfile

    from app.providers.pse import PSEProvider, list_files, parse_bo

    row = ('"CZ0005112300","ČEZ               ","BAACEZ  ","2026/10/{d}",1369.00 ,{c} ,1360.00 ,1370.00 ,44897 ,'
           '61331298.00 ,473\n'
           '"CZ0003561441","ACCOL.FC1 8,00/29 ","BDAACCFI","2026/10/{d}",.00 ,101.70 ,.00 ,.00 ,0 ,.00 ,0\n')
    bars = parse_bo(row.format(d="23", c="1368.00"))
    assert len(bars) == 1 and bars[0].close == 1368.0 and bars[0].open == 1369.0 and bars[0].volume == 44897
    assert list_files('<a href="pl261022.zip">x</a> pl261023.zip') == [
        (date(2026, 10, 22), "pl261022.zip"), (date(2026, 10, 23), "pl261023.zip")]

    def zipped(d, c):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr(f"BO2610{d}.csv", row.format(d=d, c=c).encode("cp1250"))
        return buf.getvalue()

    files = {"pl261022.zip": zipped("22", "1370.00"), "pl261023.zip": zipped("23", "1368.00")}

    def handler(req):
        name = str(req.url).rsplit("/", 1)[-1]
        if name in files:
            return httpx.Response(200, content=files[name])
        return httpx.Response(200, text=" ".join(files))  # directory listings

    p = PSEProvider(date(2026, 10, 1), client=httpx.Client(transport=httpx.MockTransport(handler)))
    p.limiter.min_interval = 0
    assert run_provider(session, p, today=date(2026, 10, 25)).status == "ok"
    cez = list(session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "CEZ").order_by(m.PriceBar.date)))
    assert [(b.date.day, b.close, b.source_id) for b in cez] == [(22, 1370.0, "pse"), (23, 1368.0, "pse")]
    # next run with only the newer day: merges, keeps earlier real days, never re-adds simulated ones
    p2 = PSEProvider(date(2026, 10, 1), have_through=date(2026, 10, 22),
                     client=httpx.Client(transport=httpx.MockTransport(handler)))
    p2.limiter.min_interval = 0
    assert run_provider(session, p2, today=date(2026, 10, 25)).status == "ok"
    cez = list(session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "CEZ")))
    assert len(cez) == 2 and {b.source_id for b in cez} == {"pse"}


def test_index_provider_parsers():
    from app.providers.indices import parse_nikkei, parse_stoxx

    sx = parse_stoxx("Date;Symbol;Indexvalue;\n22.10.2026;SX5E;6100.10;\n23.10.2026;SX5E;6068.22;\n", "SX5E")
    assert [(b.date, b.close) for b in sx] == [(date(2026, 10, 22), 6100.1), (date(2026, 10, 23), 6068.22)]
    nk = parse_nikkei('Date of Data,Close,Open,High,Low\n"2026/10/23","62693.16","62667.05","62786.89","61462.61"\n'
                      '"Copyright Nikkei Inc."\n')
    assert len(nk) == 1 and nk[0].close == 62693.16 and nk[0].high == 62786.89


def test_twelve_data_parsing_and_errors():
    from app.providers.twelvedata import RateLimited, parse_series

    bars = parse_series("AAPL", json.loads(fx("td_aapl.json")), "USD")
    assert len(bars) == 30 and bars == sorted(bars, key=lambda b: b.date)
    assert all(b.open and b.high >= b.low and b.volume for b in bars)
    with pytest.raises(ProviderError, match="demo"):
        parse_series("SPY", json.loads(fx("td_refusal.json")))
    with pytest.raises(RateLimited):
        parse_series("SPY", {"status": "error", "code": 429, "message": "run out of credits"})
    with pytest.raises(ProviderError, match="expected EUR"):
        parse_series("AAPL", json.loads(fx("td_aapl.json")), "EUR")  # wrong listing is refused, not mislabelled


def test_twelve_data_skips_refused_symbols_and_merges_daily_updates(client, session):
    from app.providers.twelvedata import TwelveDataProvider

    aapl = fx("td_aapl.json")

    def body(req):
        return aapl if req.url.params["symbol"] == "AAPL" else fx("td_refusal.json")

    p = TwelveDataProvider("k", date(2021, 1, 1), {}, {"AAPL": "USD", "MSFT": "USD"},
                           client=client_for({"twelvedata": body}))
    p.limiter.min_interval = 0
    run = run_provider(session, p, today=date(2026, 10, 25))
    assert run.status == "partial" and "MSFT" in run.message  # MSFT refused: logged, AAPL still stored
    rows = list(session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "AAPL")))
    assert len(rows) == 30 and {r.source_id for r in rows} == {"twelvedata"}
    msft = session.scalars(select(m.PriceBar).where(m.PriceBar.instrument_id == "MSFT"))
    assert {r.source_id for r in msft} == {"demo"}


def test_provider_errors_never_contain_api_keys():
    from app.providers.base import redact
    from app.providers.twelvedata import TwelveDataProvider

    assert "secret" not in redact("https://x.test/q?symbol=SAP&apikey=secret&api_token=secret")
    p = TwelveDataProvider("secret-key-123", date(2021, 1, 1), {}, {"AAPL": "USD"},
                           client=client_for({"twelvedata": 404}))
    p.limiter.min_interval = 0
    with pytest.raises(ProviderError) as exc:
        p.fetch()
    assert "secret-key-123" not in str(exc.value) and "apikey=***" in str(exc.value)


def test_real_prices_drop_simulated_fundamentals(client, session):
    from app.providers.twelvedata import TwelveDataProvider

    assert client.get("/api/instruments/MSFT").json()["fundamentals"]["pe_ttm"]  # simulated, consistent
    p = TwelveDataProvider("k", date(2021, 1, 1), {}, {"MSFT": "USD"}, simulated_profile_ids={"MSFT"},
                           client=client_for({"twelvedata": fx("td_aapl.json")}))
    p.limiter.min_interval = 0
    run_provider(session, p, today=date(2026, 10, 25))
    from app.services.series import cache

    cache.invalidate()
    f = client.get("/api/instruments/MSFT").json()["fundamentals"]
    assert f["pe_ttm"] is None and f["market_cap"] is None  # never a real price over a simulated EPS


def test_alpha_vantage_is_not_an_enabled_source_while_twelve_data_supplies_prices():
    from app.config import Settings
    from app.services.coverage import catalogue

    def enabled(**keys):
        return {c["source_id"]: c["enabled"] for c in catalogue(Settings(**keys))}

    both = enabled(alpha_vantage_api_key="a", twelve_data_api_key="t")
    assert both["twelvedata"] and not both["alphavantage"]
    only_av = enabled(alpha_vantage_api_key="a", twelve_data_api_key="")
    assert only_av["alphavantage"] and not only_av["twelvedata"]
