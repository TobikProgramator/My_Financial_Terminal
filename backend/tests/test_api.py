def test_meta_reports_demo_mode(client):
    r = client.get("/api/meta").json()
    assert r["mode"] == "demo"
    assert r["as_of"] == "2026-10-23"
    assert any(s["id"] == "demo" and s["is_demo"] for s in r["sources"])


def test_dashboard_sections(client):
    d = client.get("/api/dashboard").json()
    assert {"snapshot", "cross_asset", "indicators", "news", "events", "anomalies"} <= set(d)
    assert d["snapshot"]["indices"][0]["id"] == "SPX"
    assert all(e["status"] == "upcoming" for e in d["events"])
    assert any(a["instrument_id"] == "TSLA" for a in d["anomalies"])


def test_instrument_detail_fundamentals_are_consistent_with_price(client):
    d = client.get("/api/instruments/NVDA").json()
    f, p = d["fundamentals"], d["profile"]
    assert abs(f["pe_ttm"] - d["last"] / p["eps_ttm"]) < 0.01
    assert abs(f["market_cap"] - d["last"] * p["shares_out_bn"] * 1e9) < 1e6
    assert d["provenance"]["is_demo"] is True
    assert d["stats"]["beta_benchmark"] == "SPX"
    assert any(n["id"] == "n-chip-rally" for n in d["news"])


def test_unknown_instrument_404_and_bad_range_422(client):
    assert client.get("/api/instruments/NOPE").status_code == 404
    assert client.get("/api/instruments/SPX/history?range=7Q").status_code == 422


def test_history_ranges(client):
    h = client.get("/api/instruments/BTC/history?range=1M").json()
    assert 28 <= len(h["bars"]) <= 32  # 7-day calendar
    h = client.get("/api/instruments/SPX/history?range=1M").json()
    assert 20 <= len(h["bars"]) <= 24
    assert h["bars"][-1]["t"] == "2026-10-23"


def test_explorer_sort_puts_missing_last(client):
    items = client.get("/api/instruments?sort=pe_ttm&order=asc").json()["items"]
    pes = [i["pe_ttm"] for i in items]
    first_none = pes.index(None)
    assert all(v is not None for v in pes[:first_none]) and all(v is None for v in pes[first_none:])
    assert pes[:first_none] == sorted(pes[:first_none])


def test_compare_separates_yields_and_warns(client):
    c = client.get("/api/compare?ids=SPX,BTC,XAU,US10Y,ASML&range=1Y").json()
    assert set(c["price_series"]) == {"SPX", "BTC", "XAU", "ASML"}
    assert set(c["yield_series"]) == {"US10Y"}
    codes = {w["code"] for w in c["warnings"]}
    assert {"mixed_currency", "yields_separate", "calendar_aligned"} <= codes
    for series in c["price_series"].values():
        assert series[0] == 100.0
    m = {r["id"]: r for r in c["metrics"]}
    assert "total_return" in m["SPX"] and "change_bp" in m["US10Y"] and "total_return" not in m["US10Y"]
    assert c["correlation"]["SPX"]["SPX"] == 1.0


def test_compare_unknown_ids_are_reported(client):
    c = client.get("/api/compare?ids=SPX,FOO&range=1M").json()
    assert any(w["code"] == "unknown_instrument" for w in c["warnings"])
    assert [i["id"] for i in c["instruments"]] == ["SPX"]


def test_all_news_facts_resolve(client):
    items = client.get("/api/news").json()["items"]
    assert len(items) >= 10
    for it in items:
        assert it["facts"], it["id"]
        assert all(f["status"] == "ok" for f in it["facts"]), (it["id"], it["facts"])
        assert it["analysis"]["method"].startswith("template")
        assert all(i["attributed_to"] for i in it["interpretations"])


def test_calendar_previous_values_match_indicator_series(client):
    cal = client.get("/api/calendar").json()["events"]
    cpi = next(e for e in cal if e["id"] == "us-cpi-2026-10-16")
    ind = client.get("/api/indicators/US_CPI").json()
    assert cpi["actual"] == ind["latest"]["value"]
    assert cpi["status"] == "released" and cpi["surprise"] < 0
    fomc = next(e for e in cal if e["id"] == "fomc-2026-10-28")
    assert fomc["status"] == "upcoming" and fomc["actual"] is None


def test_real_estate_metrics(client):
    o = client.get("/api/real-estate/overview").json()
    assert len(o["regions"]) == 14
    pha = next(r for r in o["regions"] if r["id"] == "PHA")
    assert pha["flat_price_m2"] == max(r["flat_price_m2"] for r in o["regions"])
    assert pha["price_to_income"] == round(pha["flat_price_m2"] * 70 / (pha["wage"] * 12), 2)
    assert o["national"]["flat_price_m2"] and o["gaps"]
    d = client.get("/api/real-estate/regions/PHA").json()
    assert d["index_history"][0]["period"] == "2016-01-01" and len(d["index_history"]) == 43
    assert [h["period"][:4] for h in d["flat_price_history"]] == [str(y) for y in range(2016, 2026)]


def test_watchlist_lifecycle(client):
    wl = client.post("/api/watchlists", json={"name": "Test list"}).json()
    wid = wl["id"]
    r = client.post(f"/api/watchlists/{wid}/items", json={"instrument_id": "nvda"})
    assert r.status_code == 201 and r.json()["items"][0]["id"] == "NVDA"
    assert client.post(f"/api/watchlists/{wid}/items", json={"instrument_id": "NVDA"}).status_code == 409
    assert client.post(f"/api/watchlists/{wid}/items", json={"instrument_id": "NOPE"}).status_code == 404
    assert client.patch(f"/api/watchlists/{wid}", json={"name": "Renamed"}).json()["name"] == "Renamed"
    assert client.delete(f"/api/watchlists/{wid}/items/NVDA").json()["items"] == []
    assert client.delete(f"/api/watchlists/{wid}").status_code == 204
    assert client.get(f"/api/watchlists/{wid}/items").status_code in (404, 405)
    assert client.post("/api/watchlists", json={"name": ""}).status_code == 422


def test_notes_and_comparisons_and_reset(client):
    n = client.post("/api/workspace/notes", json={"title": "Gold idea", "body": "x", "instrument_id": "XAU"}).json()
    assert client.put(f"/api/workspace/notes/{n['id']}", json={"title": "Gold", "body": "y"}).json()["body"] == "y"
    c = client.post("/api/workspace/comparisons", json={"name": "C", "instrument_ids": ["spx", "btc"]}).json()
    assert c["instrument_ids"] == ["SPX", "BTC"]
    assert client.post("/api/demo/reset").json()["status"] == "ok"
    names = [w["name"] for w in client.get("/api/watchlists").json()["items"]]
    assert names == ["Core markets", "Czech focus"]
    assert len(client.get("/api/workspace/notes").json()["items"]) == 1


def test_search(client):
    items = client.get("/api/search?q=brno").json()["items"]
    assert items and items[0]["type"] == "region"
    assert client.get("/api/search?q=nvd").json()["items"][0]["id"] == "NVDA"


def test_instrument_macro_context_marks_why_each_indicator_is_shown(client):
    d = client.get("/api/instruments/NVDA").json()
    ctx = d["macro_context"]
    assert 1 <= len(ctx) <= 5
    assert {c["reason"] for c in ctx} <= {"linked", "region"}
    assert all(c["latest"] is not None for c in ctx)
    # linked indicators (referenced by items/events that mention NVDA) come before region-only ones
    reasons = [c["reason"] for c in ctx]
    assert reasons == sorted(reasons, key=lambda r: r != "linked")


def test_indicator_detail_links_to_instruments_and_news(client):
    d = client.get("/api/indicators/FED_FUNDS").json()
    assert "news" in d and "related_instruments" in d
    assert all({"id", "name", "mentions"} <= set(r) for r in d["related_instruments"])
    assert all(isinstance(n["id"], str) for n in d["news"])


def test_anomalies_carry_news_counts_not_explanations(client):
    a = client.get("/api/dashboard").json()["anomalies"]
    assert a and all(isinstance(x["news_count"], int) and x["news_count"] >= 0 for x in a)
    tsla = next(x for x in a if x["instrument_id"] == "TSLA")
    assert tsla["news_count"] >= 1


def test_search_finds_intelligence_items(client):
    items = client.get("/api/search?q=fed cut").json()["items"]
    assert any(i["type"] == "news" and i["href"].startswith("/intelligence?item=") for i in items)


def test_provenance_reports_retrieval_and_cadence(client):
    p = client.get("/api/instruments/SPX").json()["provenance"]
    assert p["update_frequency"] == "End of day" and p["stale"] is False and p["is_demo"] is True
    assert "as_of" in p and "retrieved_at" in p


def test_compare_currency_conversion_uses_same_day_fx(client):
    native = client.get("/api/compare?ids=PX,SPX&range=1Y").json()
    conv = client.get("/api/compare?ids=PX,SPX&range=1Y&currency=USD").json()
    assert conv["currency"] == "USD"
    px_n, px_c = native["absolute_series"]["PX"], conv["absolute_series"]["PX"]
    eurczk = client.get("/api/instruments/EURCZK/history?range=1Y").json()["bars"]
    eurusd = client.get("/api/instruments/EURUSD/history?range=1Y").json()["bars"]
    d = conv["dates"][-1]
    czk = next(b["c"] for b in reversed(eurczk) if b["t"] <= d)
    usd = next(b["c"] for b in reversed(eurusd) if b["t"] <= d)
    assert abs(px_c[-1] - px_n[-1] * usd / czk) / px_c[-1] < 1e-6
    assert conv["absolute_series"]["SPX"] == native["absolute_series"]["SPX"]  # already USD: untouched
    assert any(w["code"] == "fx_converted" for w in conv["warnings"])
    assert next(r for r in conv["metrics"] if r["id"] == "PX")["currency"] == "USD"


def test_compare_relative_and_rolling_correlation_against_a_benchmark(client):
    c = client.get("/api/compare?ids=NVDA,SPX&range=1Y&benchmark=SPX&window=63").json()
    assert c["benchmark"] == "SPX"
    rel, nv, sp = c["relative_series"]["NVDA"], c["price_series"]["NVDA"], c["price_series"]["SPX"]
    assert abs(rel[-1] - nv[-1] / sp[-1] * 100) < 0.01 and abs(rel[0] - 100) < 1e-6
    roll = c["rolling_correlation"]["NVDA"]
    assert len(roll) == len(c["dates"]) and roll[0] is None
    assert roll[-1] is not None and -1 <= roll[-1] <= 1
    assert sum(v is None for v in roll) >= 62  # undefined until the window is full
    assert client.get("/api/compare?ids=NVDA&currency=XYZ").status_code == 422


def test_history_intervals_overlays_and_available_ranges(client):
    h = client.get("/api/instruments/SPX/history?range=1Y&interval=W&sma=20,50").json()
    assert h["interval"] == "W" and 50 <= len(h["bars"]) <= 54
    assert set(h["overlays"]) == {"sma20", "sma50"} and len(h["overlays"]["sma50"]) == len(h["bars"])
    assert h["overlays"]["sma50"][-1] is not None  # computed on full history, so defined inside the window
    assert "MAX" in h["available_ranges"] and "1D" not in h["available_ranges"]
    assert client.get("/api/instruments/SPX/history?sma=7").status_code == 422
    assert client.get("/api/instruments/SPX/history?interval=H").status_code == 422


def test_explorer_never_interleaves_yield_bp_with_price_returns(client):
    items = client.get("/api/instruments?sort=perf.1Y&order=desc").json()["items"]
    kinds = [i["quote_type"] for i in items if i["perf"].get("1Y") is not None]
    assert kinds == sorted(kinds, key=lambda k: k != "price")  # all prices first, then yields
    prices = [i["perf"]["1Y"] for i in items if i["quote_type"] == "price" and i["perf"].get("1Y") is not None]
    assert prices == sorted(prices, reverse=True)


def test_released_events_report_same_day_moves_only_from_matching_sources(client):
    cal = client.get("/api/calendar").json()
    released = [e for e in cal["events"] if e["status"] == "released" and e["related_instruments"]]
    assert released
    assert all(e["market_reaction"] == [] for e in cal["events"] if e["status"] == "upcoming")
    meta = {s["id"]: s["is_demo"] for s in client.get("/api/meta").json()["sources"]}
    seen = 0
    for e in released:
        for r in e["market_reaction"]:
            assert r["date"] == e["scheduled_at"][:10] and r["id"] in e["related_instruments"]
            assert meta[r["source_id"]] == meta[e["source_id"]]  # never simulated event + real move
            seen += 1
    assert seen > 0
