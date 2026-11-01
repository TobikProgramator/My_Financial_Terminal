"""Realitní pes integration: adapter, quota-aware cache and API. Mocked transport only (no quota is used).

Payloads follow the provider's OpenAPI schema (v1.0.0); values are test fixtures, not market data.
"""

import json
import logging
import threading
import time
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.config import Settings, get_settings
from app.main import app
from app.providers.realitnipes import (
    InvalidQuery,
    ProviderFailure,
    RealitniPesClient,
    normalize_offer,
    validate_query,
)
from app.services import auth, listings
from app.services import realestate as re_service
from tests.test_real_only import fresh_session

TOKEN = "rp_live_SECRET_token_123"
# The reset must stay in the future: once it passes, the stored quota counts as stale and the reserve no longer applies.
HEADERS = {"X-RateLimit-Limit": "100", "X-RateLimit-Remaining": "87", "X-RateLimit-Reset": "2099-01-01T00:00:00Z",
           "X-Request-Id": "req-1"}


def offer(i: int, **kw) -> dict:
    base = {"id": f"of-{i}", "firstSeenAt": "2026-10-20T08:00:00Z", "lastChangedAt": "2026-10-24T08:00:00Z",
            "isLive": True, "location": {"lat": 50.08, "lng": 14.43}, "title": f"Prodej bytu 2+kk {i}",
            "city": "Praha", "district": "Praha 3", "offerType": "sale", "type": "apartment", "arrangement": "2+kk",
            "priceTotal": 6_000_000 + i * 100_000, "livingArea": 50 + i, "balcony": True, "elevator": False}
    return {**base, **kw}


def page(items: list[dict], has_more: bool = False, cursor: str | None = None) -> dict:
    return {"data": items, "pagination": {"limit": 25, "count": len(items), "hasMore": has_more, "nextCursor": cursor}}


class Upstream:
    """A mock Realitní pes: records every request and answers from a handler."""

    def __init__(self, handler):
        self.handler, self.requests = handler, []

    def client(self, settings: Settings) -> RealitniPesClient:
        def h(req: httpx.Request) -> httpx.Response:
            self.requests.append(req)
            return self.handler(req)
        return RealitniPesClient(settings.realitni_pes_api_token, client=httpx.Client(transport=httpx.MockTransport(h)),
                                 sleep=lambda _s: None, jitter=lambda: 0.0)


def ok(body: dict, headers: dict | None = None) -> httpx.Response:
    return httpx.Response(200, json=body, headers=headers or HEADERS)


def err(status: int, code: str, message: str = "x", details=None) -> httpx.Response:
    body = {"error": {"code": code, "message": message, **({"details": details} if details else {})},
            "requestId": "req-err"}
    return httpx.Response(status, json=body, headers={"X-Request-Id": "req-err"})


@pytest.fixture()
def settings():
    return Settings(realitni_pes_api_token=TOKEN, realitni_pes_reserve_requests=1)


@pytest.fixture()
def upstream(monkeypatch):
    holder = {}

    def install(handler):
        up = Upstream(handler)
        monkeypatch.setattr(listings, "client_factory", up.client)
        holder["up"] = up
        return up
    return install


# ---------------------------------------------------------------- adapter

def test_token_goes_in_the_authorization_header_never_the_url(settings, upstream, tmp_path):
    up = upstream(lambda req: ok(page([offer(1)])))
    listings.search(fresh_session(tmp_path), settings, {"address": "Praha", "radiusMeters": 5000})
    req = up.requests[0]
    assert req.headers["Authorization"] == f"Bearer {TOKEN}"
    assert TOKEN not in str(req.url) and "token" not in req.url.params


def test_connection_check_reads_plan_and_quota(settings, upstream, tmp_path):
    me = {"token": {"id": "t1", "prefix": "rp_live"}, "plan": {"id": "basicV2", "name": "Hlídač",
          "requestsPerMonth": 100, "historyMonths": 0},
          "usage": {"month": "2026-10", "requestsUsed": 13, "requestsRemaining": 87,
                    "resetsAt": "2026-11-01T00:00:00Z"}}
    upstream(lambda req: ok(me))
    s = fresh_session(tmp_path)
    out = listings.check_connection(s, settings)
    assert out["state"] == "ok" and out["tested"] and out["plan"]["name"] == "Hlídač"
    assert out["quota"]["limit"] == 100 and out["quota"]["remaining"] == 87
    assert out["quota"]["resets_at"].startswith("2026-11-01")
    again = listings.check_connection(s, settings)  # within the cooldown: no second request
    assert again["tested"] is False


def test_invalid_credentials_are_classified_and_never_echo_the_token(settings, upstream, tmp_path, caplog):
    up = upstream(lambda req: err(401, "unauthorized", f"Unknown token {TOKEN}"))
    s = fresh_session(tmp_path)
    with caplog.at_level(logging.DEBUG), pytest.raises(ProviderFailure) as exc:
        listings.search(s, settings, {"district": "Praha 3"})
    assert exc.value.code == "unauthorized" and TOKEN not in str(exc.value)
    assert len(up.requests) == 1  # never retried
    assert listings.status(s, settings)["state"] == "unauthorized"
    assert TOKEN not in caplog.text and TOKEN not in (listings.status(s, settings)["last_error"] or "")


def test_quota_exhaustion_is_not_retried_and_blocks_further_requests(settings, upstream, tmp_path):
    up = upstream(lambda req: err(429, "quota-exceeded", "Monthly quota used up"))
    s = fresh_session(tmp_path)
    with pytest.raises(ProviderFailure) as exc:
        listings.search(s, settings, {"district": "Praha 3"})
    assert exc.value.code == "quota_exceeded" and len(up.requests) == 1
    st = listings.status(s, settings)
    assert st["state"] == "quota_exceeded" and st["quota"]["remaining"] == 0
    with pytest.raises(ProviderFailure):  # a different search: refused locally, nothing sent
        listings.search(s, settings, {"district": "Praha 5"})
    assert len(up.requests) == 1


def test_reserve_stops_uncached_requests_before_the_quota_runs_out(settings, upstream, tmp_path):
    low = {**HEADERS, "X-RateLimit-Remaining": "1"}
    up = upstream(lambda req: ok(page([offer(1)]), low))
    s = fresh_session(tmp_path)
    listings.search(s, settings, {"district": "Praha 3"})
    with pytest.raises(ProviderFailure) as exc:
        listings.search(s, settings, {"district": "Praha 5"})
    assert exc.value.code == "reserve_reached" and len(up.requests) == 1
    # the cached search is still served
    assert listings.search(s, settings, {"district": "Praha 3"})["freshness"]["state"] == "cached"


def test_timeouts_retry_with_bounded_backoff_then_fail(settings, upstream, tmp_path):
    def handler(req):
        raise httpx.ReadTimeout("slow", request=req)
    up = upstream(handler)
    with pytest.raises(ProviderFailure) as exc:
        listings.search(fresh_session(tmp_path), settings, {"district": "Praha 3"})
    assert exc.value.code == "timeout" and len(up.requests) == 3  # 1 + max_retries


def test_server_errors_retry_and_recover(settings, upstream, tmp_path):
    calls = iter([httpx.Response(503), ok(page([offer(1)]))])
    up = upstream(lambda req: next(calls))
    out = listings.search(fresh_session(tmp_path), settings, {"district": "Praha 3"})
    assert len(out["items"]) == 1 and len(up.requests) == 2


def test_backoff_grows_exponentially_with_jitter():
    slept = []
    c = RealitniPesClient(TOKEN, client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(500))),
                          sleep=slept.append, jitter=lambda: 0.5, max_retries=2, backoff_seconds=0.5)
    with pytest.raises(ProviderFailure):
        c.request("/v1/offers")
    assert slept == [0.5, 1.0]


def test_malformed_responses_are_rejected(settings, upstream, tmp_path):
    upstream(lambda req: ok({"data": [{"title": "no id"}], "pagination": {"hasMore": False, "nextCursor": None}}))
    with pytest.raises(ProviderFailure) as exc:
        listings.search(fresh_session(tmp_path), settings, {"district": "Praha 3"})
    assert exc.value.code == "malformed"
    upstream(lambda req: httpx.Response(200, text="<html>maintenance</html>"))
    with pytest.raises(ProviderFailure) as exc:
        listings.search(fresh_session(tmp_path), settings, {"district": "Praha 9"})
    assert exc.value.code == "malformed"


def test_invalid_filters_are_rejected_locally():
    with pytest.raises(InvalidQuery) as exc:
        validate_query({"offerType": "lease", "priceMin": "5", "priceMax": "1", "radiusMeters": 500, "foo": 1})
    params = {p for p, _ in exc.value.problems}
    assert {"offerType", "priceMin", "radiusMeters", "foo"} <= params
    q = {"address": "Brno", "radiusMeters": "3000", "priceMax": "8000000.0", "sort": "-firstSeenAt"}
    assert validate_query(q) == {**q, "priceMax": "8000000"}


def test_provider_400_details_are_shown(settings, upstream, tmp_path):
    upstream(lambda req: err(400, "invalid-request", "bad", [{"path": "district", "message": "unknown district"}]))
    with pytest.raises(ProviderFailure) as exc:
        listings.search(fresh_session(tmp_path), settings, {"district": "Atlantis"})
    assert exc.value.code == "invalid_request" and "district: unknown district" in exc.value.message


# ---------------------------------------------------------------- normalisation

def test_prices_areas_and_missing_values_are_normalised():
    o = normalize_offer(offer(0, priceTotal=7_500_000, livingArea=60))
    assert o["price_total"] == 7_500_000 and o["living_area"] == 60 and o["price_per_m2"] == 125_000
    assert o["features"] == ["balcony"]  # false and absent features are not listed
    zero = normalize_offer(offer(0, priceTotal=0))
    assert zero["price_total"] is None and zero["price_note"] == "listed as 0" and zero["price_per_m2"] is None
    raw = offer(0)
    del raw["priceTotal"], raw["livingArea"], raw["city"]
    missing = normalize_offer(raw)
    assert missing["price_total"] is None and missing["price_note"] == "not published"
    assert missing["living_area"] is None and missing["city"] is None and missing["price_per_m2"] is None
    rent = normalize_offer(offer(0, offerType="rent", priceTotal=24_000, livingArea=60))
    assert rent["price_per_m2"] == 400  # CZK per m2 per month


def test_detail_keeps_portal_links_and_separate_price_histories(settings, upstream, tmp_path):
    detail = {**offer(7), "description": "Světlý byt", "portalLinks": [
        {"offerId": "p1", "siteId": "sreality", "url": "https://example.test/1", "isLive": True,
         "firstSeenAt": "2026-10-20T08:00:00Z"}],
        "priceHistory": [{"offerId": "p1", "siteId": "sreality", "points": [
            {"at": "2026-10-20T08:00:00Z", "priceTotal": 6_900_000},
            {"at": "2026-10-23T08:00:00Z", "priceTotal": 6_700_000}]}]}
    upstream(lambda req: ok(detail))
    out = listings.detail(fresh_session(tmp_path), settings, "of-7")
    o = out["offer"]
    assert o["description"] == "Světlý byt" and o["portal_links"][0]["url"] == "https://example.test/1"
    assert [p["price"] for p in o["price_history"][0]["points"]] == [6_900_000, 6_700_000]
    with pytest.raises(InvalidQuery):
        listings.detail(fresh_session(tmp_path), settings, "../../v1/me")


# ---------------------------------------------------------------- pagination, cache, de-duplication

def test_cursor_is_round_tripped_unchanged_with_the_same_filters(settings, upstream, tmp_path):
    cursor = "eyJvIjoyNX0=/+opaque=="

    def handler(req):
        return ok(page([offer(1)], True, cursor) if "cursor" not in req.url.params else page([offer(2)]))
    up = upstream(handler)
    s = fresh_session(tmp_path)
    first = listings.search(s, settings, {"district": "Praha 3", "sort": "-firstSeenAt"})
    assert first["pagination"] == {"has_more": True, "next_cursor": cursor, "count": 1, "limit": 25}
    second = listings.search(s, settings, {**first["query"], "cursor": first["pagination"]["next_cursor"]})
    p1, p2 = up.requests[0].url.params, up.requests[1].url.params
    assert p2["cursor"] == cursor and {k: v for k, v in p2.items() if k != "cursor"} == dict(p1)
    assert second["items"][0]["id"] == "of-2" and second["pagination"]["has_more"] is False


def test_cache_hits_expiry_refresh_and_freshness_labels(settings, upstream, tmp_path, monkeypatch):
    up = upstream(lambda req: ok(page([offer(1)])))
    s = fresh_session(tmp_path)
    q = {"district": "Praha 3"}
    assert listings.search(s, settings, q)["freshness"]["state"] == "current"
    hit = listings.search(s, settings, q)
    assert hit["freshness"]["state"] == "cached" and hit["freshness"]["provider"] == "Realitní pes"
    assert len(up.requests) == 1
    base = listings._now()
    monkeypatch.setattr(listings, "_now", lambda: base + timedelta(hours=settings.realitni_pes_search_ttl_hours + 1))
    assert listings.search(s, settings, q)["freshness"]["state"] == "current" and len(up.requests) == 2
    listings.search(s, settings, q, refresh=True)
    assert len(up.requests) == 3


def test_provider_outage_serves_the_last_result_labelled_stale(settings, upstream, tmp_path, monkeypatch):
    upstream(lambda req: ok(page([offer(1)])))
    s = fresh_session(tmp_path)
    listings.search(s, settings, {"district": "Praha 3"})
    upstream(lambda req: httpx.Response(503))
    later = listings._now() + timedelta(hours=settings.realitni_pes_stale_after_hours + 30)
    monkeypatch.setattr(listings, "_now", lambda: later)
    out = listings.search(s, settings, {"district": "Praha 3"})
    assert out["items"][0]["id"] == "of-1"
    assert out["freshness"]["state"] == "stale" and out["freshness"]["warning"]["code"] == "provider_error"


def test_concurrent_identical_searches_make_one_upstream_request(settings, upstream, tmp_path):
    def slow(req):
        time.sleep(0.2)
        return ok(page([offer(1)]))
    up = upstream(slow)
    from sqlalchemy.orm import Session
    engine = fresh_session(tmp_path).get_bind()
    results, errors = [], []

    def run():
        try:
            with Session(engine) as s:
                results.append(listings.search(s, settings, {"district": "Praha 8"})["freshness"]["state"])
        except Exception as exc:  # pragma: no cover - surfaced by the assertion below
            errors.append(exc)
    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors and len(up.requests) == 1
    assert sorted(results) == ["cached", "cached", "cached", "current"]


def test_empty_results_and_sample_statistics_scope(settings, upstream, tmp_path):
    upstream(lambda req: ok(page([])))
    out = listings.search(fresh_session(tmp_path), settings, {"district": "Praha 3"})
    assert out["items"] == [] and out["stats"]["listings"] == 0 and out["stats"]["price"] is None
    stats = listings.sample_stats([normalize_offer(offer(i)) for i in range(6)])
    assert stats["price_per_m2"]["median"] and "Retrieved listings only" in stats["scope"]
    assert listings.sample_stats([normalize_offer(offer(i)) for i in range(3)])["price"] is None  # < MIN_SAMPLE


def test_not_configured_makes_no_request(upstream, tmp_path):
    up = upstream(lambda req: ok(page([])))
    s = fresh_session(tmp_path)
    with pytest.raises(ProviderFailure) as exc:
        listings.search(s, Settings(realitni_pes_api_token=""), {"district": "Praha 3"})
    assert exc.value.code == "not_configured" and not up.requests
    assert listings.status(s, Settings(realitni_pes_api_token=""))["state"] == "not_configured"


# ---------------------------------------------------------------- rental analysis and yields

def test_gross_yield_formula_and_guards():
    assert listings.gross_yield(240_000, 6_000_000) == 4.0
    assert listings.gross_yield(None, 6_000_000) is None and listings.gross_yield(240_000, 0) is None
    assert listings.gross_yield(-1, 100) is None


def test_rental_analysis_estimates_yield_only_with_enough_comparables(settings, upstream, tmp_path):
    def handler(req):
        if req.url.params["offerType"] == "rent":
            return ok(page([offer(i, offerType="rent", priceTotal=20_000 + i * 500, livingArea=50) for i in range(6)]))
        return ok(page([offer(i, priceTotal=5_000_000, livingArea=50) for i in range(6)]))
    up = upstream(handler)
    out = listings.rental_analysis(fresh_session(tmp_path), settings, {"district": "Praha 3", "type": "apartment"})
    e = out["estimate"]
    assert e["rent_per_m2_median"] == 425 and e["sale_price_per_m2_median"] == 100_000  # 400..450 CZK/m2
    assert e["gross_yield_pct"] == round(425 * 12 / 100_000 * 100, 2) == 5.1
    assert "Advertised prices" in e["method"] and len(up.requests) == 2

    upstream(lambda req: ok(page([offer(1, offerType=req.url.params["offerType"])])))
    thin = listings.rental_analysis(fresh_session(tmp_path), settings, {"district": "Praha 4"})
    assert thin["estimate"] is None  # insufficient data, never a guess


def test_asking_prices_stay_separate_from_official_transaction_statistics(settings, upstream, tmp_path):
    upstream(lambda req: ok(page([offer(i) for i in range(6)])))
    s = fresh_session(tmp_path)
    listings.search(s, settings, {"district": "Praha 3"})
    o = re_service.overview(s)  # official statistics only: no listing data leaks in
    assert o["regions"] == [] and o["national"] is None
    assert s.query(m.ReSeries).count() == 0


# ---------------------------------------------------------------- API and ownership

def test_api_errors_and_saved_property_ownership(client, upstream):
    upstream(lambda req: ok(page([offer(1)])))
    app.dependency_overrides[get_settings] = lambda: Settings(realitni_pes_api_token=TOKEN)
    try:
        c = TestClient(app)
        r = c.get("/api/real-estate/listings", params={"district": "Praha 3", "offerType": "lease"})
        assert r.status_code == 422 and r.json()["detail"]["code"] == "invalid_query"
        r = c.get("/api/real-estate/listings", params={"district": "Praha 3"})
        assert r.status_code == 200 and r.json()["items"][0]["id"] == "of-1"
        assert TOKEN not in r.text and TOKEN not in c.get("/api/real-estate/provider").text
        assert c.get("/api/real-estate/listings/recent").json()["items"][0]["query"]["district"] == "Praha 3"

        tok = c.post("/api/auth/dev-login", json={"email": "petra@reality.cz", "name": "Petra"}).json()["session_token"]
        petra = TestClient(app, cookies={auth.SESSION_COOKIE_NAME: tok})
        saved = petra.post("/api/real-estate/saved", json={"offer_id": "of-1", "title": "Byt", "price_total": 6e6})
        assert saved.status_code == 201
        assert petra.post("/api/real-estate/saved", json={"offer_id": "of-1"}).json()["id"] == saved.json()["id"]
        guest = TestClient(app)
        assert all(x["offer_id"] != "of-1" for x in guest.get("/api/real-estate/saved").json()["items"])
        assert guest.delete(f"/api/real-estate/saved/{saved.json()['id']}").status_code == 404
        assert petra.delete(f"/api/real-estate/saved/{saved.json()['id']}").status_code == 204
    finally:
        app.dependency_overrides.pop(get_settings, None)


def test_status_endpoint_makes_no_upstream_request(client, upstream):
    up = upstream(lambda req: ok(page([])))
    app.dependency_overrides[get_settings] = lambda: Settings(realitni_pes_api_token=TOKEN)
    try:
        body = TestClient(app).get("/api/real-estate/provider").json()
        assert body["configured"] is True and not up.requests
        assert json.dumps(body).count(TOKEN) == 0
    finally:
        app.dependency_overrides.pop(get_settings, None)


def test_quota_never_rises_within_a_period_when_responses_arrive_out_of_order(settings, upstream, tmp_path):
    remaining = iter(["7", "8"])  # the later answer carries an older (higher) figure
    upstream(lambda req: ok(page([offer(1)]), {**HEADERS, "X-RateLimit-Remaining": next(remaining)}))
    s = fresh_session(tmp_path)
    listings.search(s, settings, {"district": "Praha 3"})
    listings.search(s, settings, {"district": "Praha 5"})
    st = listings.status(s, settings)
    assert st["quota"]["remaining"] == 7 and st["requests_this_month"] == 2
