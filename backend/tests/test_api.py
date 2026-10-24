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
    assert abs(pha["gross_yield"] - pha["rent_per_m2"] * 12 / pha["price_per_m2"]) < 1e-4
    assert pha["gross_yield"] == min(r["gross_yield"] for r in o["regions"])
    assert pha["yield_spread"] < 0
    d = client.get("/api/real-estate/regions/PHA").json()
    assert d["history"][0]["period"] == "2016-01-01" and len(d["history"]) == 43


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
