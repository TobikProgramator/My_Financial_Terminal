"""Quota-aware access to Realitní pes listings: cache, request de-duplication, status and sample statistics.

The provider's monthly quota is small (10-1,000 requests, every page and ``/v1/me`` included), so:

* nothing calls it automatically: every upstream request follows an explicit user action (search, next
  page, open a listing, test the connection), and identical requests are answered from a shared cache
  for ``REALITNI_PES_SEARCH_TTL_HOURS`` / ``..._DETAIL_TTL_HOURS``;
* concurrent identical requests wait on one lock and reuse the first one's result (single flight);
* quota is read from the ``X-RateLimit-*`` headers of every response (free) and from ``/v1/me`` when the
  user tests the connection; uncached requests stop once only ``REALITNI_PES_RESERVE_REQUESTS`` remain;
* when the provider fails, the last cached result is served and labelled CACHED or STALE with the
  error; it is never replaced by anything synthetic.

Statistics here describe the **retrieved sample** only (one page of at most 50 listings), never the market.
"""

from __future__ import annotations

import hashlib
import json
import statistics
import threading
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.providers.realitnipes import (
    PROVIDER_ID,
    PROVIDER_NAME,
    InvalidQuery,
    ProviderFailure,
    RealitniPesClient,
    Response,
    validate_query,
)

DEFAULT_LIMIT = 25
MIN_SAMPLE = 5  # fewer listings than this: no sample statistic, no yield estimate
CONNECTION_TEST_COOLDOWN = timedelta(minutes=10)
COUNTED_FAILURES = {400, 401, 403, 404, 429}  # the provider does not count 5xx or its 504 timeout


def default_client(settings: Settings) -> RealitniPesClient:
    return RealitniPesClient(settings.realitni_pes_api_token, settings.realitni_pes_base_url,
                             settings.realitni_pes_timeout_seconds)


#: replaced in tests with a factory returning a client on a mock transport
client_factory: Callable[[Settings], RealitniPesClient] = default_client

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock(key: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(key, threading.Lock())


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None, microsecond=0)


def cache_key(endpoint: str, params: dict) -> str:
    return hashlib.sha256(json.dumps({"e": endpoint, "p": params}, sort_keys=True).encode()).hexdigest()


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() + "Z" if d else None


# ---------------------------------------------------------------- status and quota bookkeeping

def _status_row(session: Session) -> m.ProviderStatus:
    row = session.get(m.ProviderStatus, PROVIDER_ID)
    if row is None:
        with _lock("status-row"):
            try:
                with session.begin_nested():  # flushed here, so later lookups in this session find it
                    session.add(m.ProviderStatus(provider=PROVIDER_ID, state="unknown", requests_made=0))
            except IntegrityError:
                pass  # created concurrently by another request
            row = session.get(m.ProviderStatus, PROVIDER_ID)
    return row


def _count(row: m.ProviderStatus, now: datetime) -> None:
    month = now.strftime("%Y-%m")
    if row.month != month:
        row.month, row.requests_made = month, 1
    else:  # atomic in SQL, so concurrent requests cannot lose an increment
        row.requests_made = m.ProviderStatus.requests_made + 1


def _apply_quota(row: m.ProviderStatus, resp: Response, now: datetime) -> None:
    """Responses can finish out of order; within one quota period the remaining count only ever falls."""
    q = resp.quota
    if q.limit is None and q.remaining is None:
        return
    same_period = q.reset_at is not None and row.quota_reset_at == q.reset_at
    if q.remaining is not None:
        row.quota_remaining = min(q.remaining, row.quota_remaining) if same_period and row.quota_remaining is not None \
            else q.remaining
    row.quota_limit = q.limit if q.limit is not None else row.quota_limit
    row.quota_reset_at = q.reset_at or row.quota_reset_at
    row.quota_observed_at = max(now, row.quota_observed_at) if row.quota_observed_at else now


def _record_success(session: Session, resp: Response, now: datetime) -> None:
    row = _status_row(session)
    row.state = "ok"
    row.last_success_at = max(now, row.last_success_at) if row.last_success_at else now
    _apply_quota(row, resp, now)
    _count(row, now)


STATE_FOR = {"unauthorized": "unauthorized", "quota_exceeded": "quota_exceeded", "timeout": "unavailable",
             "network": "unavailable", "provider_error": "unavailable", "malformed": "malformed",
             "not_configured": "not_configured"}


def _record_failure(session: Session, f: ProviderFailure, now: datetime) -> None:
    if f.code in ("reserve_reached", "invalid_request"):
        return  # nothing was sent, or the request was ours to fix: the connection state is unchanged
    row = _status_row(session)
    row.state = STATE_FOR.get(f.code, row.state if row.state != "unknown" else "ok")
    row.last_error, row.last_error_code, row.last_error_at = f.message, f.code, now
    if f.code == "quota_exceeded":
        row.quota_remaining, row.quota_observed_at = 0, now
    if f.status in COUNTED_FAILURES:
        _count(row, now)


def _reserve_failure(row: m.ProviderStatus, settings: Settings, now: datetime) -> ProviderFailure | None:
    rem = row.quota_remaining
    if rem is None or rem > settings.realitni_pes_reserve_requests:
        return None
    if row.quota_reset_at is not None and now >= row.quota_reset_at:
        return None  # a new month: the stored figure is out of date, let one request refresh it
    return ProviderFailure(
        "reserve_reached" if rem > 0 else "quota_exceeded",
        f"{rem} Realitní pes request{'s' if rem != 1 else ''} left this month"
        + (f" (keeping {settings.realitni_pes_reserve_requests} in reserve)" if rem > 0 else "")
        + "; only cached results are available until the quota resets"
        + (f" on {row.quota_reset_at:%d %b %Y}." if row.quota_reset_at else "."))


def status(session: Session, settings: Settings) -> dict:
    """Connection and quota as last observed. Makes no upstream request."""
    row = session.get(m.ProviderStatus, PROVIDER_ID)
    configured = bool(settings.realitni_pes_api_token)
    month = _now().strftime("%Y-%m")
    state = "not_configured" if not configured else (row.state if row else "unknown")
    return {
        "provider": PROVIDER_ID, "name": PROVIDER_NAME, "configured": configured, "state": state,
        "last_success_at": _iso(row.last_success_at) if row else None,
        "last_error": row.last_error if row and state != "ok" else None,
        "last_error_code": row.last_error_code if row and state != "ok" else None,
        "last_error_at": _iso(row.last_error_at) if row else None,
        "quota": {
            "limit": row.quota_limit if row else None,
            "remaining": row.quota_remaining if row else None,
            "resets_at": _iso(row.quota_reset_at) if row else None,
            "observed_at": _iso(row.quota_observed_at) if row else None,
            "reserve": settings.realitni_pes_reserve_requests,
        },
        "plan": {"name": row.plan_name, "history_months": row.plan_history_months} if row and row.plan_name else None,
        "checked_at": _iso(row.checked_at) if row else None,
        "requests_this_month": row.requests_made if row and row.month == month else 0,
        "cache": {"search_ttl_hours": settings.realitni_pes_search_ttl_hours,
                  "detail_ttl_hours": settings.realitni_pes_detail_ttl_hours,
                  "stale_after_hours": settings.realitni_pes_stale_after_hours},
    }


def check_connection(session: Session, settings: Settings) -> dict:
    """``GET /v1/me`` (one request of the quota), at most once per cooldown; returns the status."""
    now = _now()
    row = _status_row(session)
    if row.checked_at and now - row.checked_at < CONNECTION_TEST_COOLDOWN and row.state == "ok":
        session.commit()
        return {**status(session, settings), "tested": False,
                "note": "Checked less than 10 minutes ago; showing that result to save quota."}
    client = client_factory(settings)
    with _lock("me"):
        try:
            me, resp = client.me()
        except ProviderFailure as f:
            _record_failure(session, f, now)
            row.checked_at = now
            session.commit()
            return {**status(session, settings), "tested": True}
        _record_success(session, resp, now)
        row.checked_at = now
        row.plan_name, row.plan_history_months = me["plan_name"], me["history_months"]
        row.quota_limit, row.quota_remaining = me["requests_per_month"], me["requests_remaining"]
        try:
            row.quota_reset_at = datetime.fromisoformat(me["resets_at"].replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            pass
        row.quota_observed_at = now
        session.commit()
    return {**status(session, settings), "tested": True}


# ---------------------------------------------------------------- cached, de-duplicated calls

def freshness(fetched_at: datetime, settings: Settings, now: datetime, fresh: bool) -> dict:
    age_h = (now - fetched_at).total_seconds() / 3600
    state = "current" if fresh else "stale" if age_h > settings.realitni_pes_stale_after_hours else "cached"
    return {"state": state, "retrieved_at": _iso(fetched_at), "age_hours": round(age_h, 2), "provider": PROVIDER_NAME,
            "provider_id": PROVIDER_ID}


def _cached_call(session: Session, settings: Settings, endpoint: str, params: dict, ttl_hours: float,
                 refresh: bool, fetch: Callable[[RealitniPesClient], tuple[dict, Response]]) -> tuple[dict, dict]:
    key = cache_key(endpoint, params)
    now = _now()

    def usable(row: m.ProviderCache | None) -> bool:
        return row is not None and not refresh and now - row.fetched_at < timedelta(hours=ttl_hours)

    row = session.get(m.ProviderCache, key)
    if usable(row):
        return row.payload, freshness(row.fetched_at, settings, now, False)
    with _lock(key):
        # another request for the same key may have filled the cache while this one waited
        row = session.scalar(select(m.ProviderCache).where(m.ProviderCache.key == key).execution_options(
            populate_existing=True))
        if row is not None and not refresh and now - row.fetched_at < timedelta(hours=ttl_hours):
            return row.payload, freshness(row.fetched_at, settings, now, False)
        failure = None
        if not settings.realitni_pes_api_token:
            failure = ProviderFailure("not_configured", "Realitní pes is not configured: set REALITNI_PES_API_TOKEN "
                                                        "in backend/.env and restart the API.")
        else:
            failure = _reserve_failure(_status_row(session), settings, now)
        if failure is None:
            try:
                payload, resp = fetch(client_factory(settings))
            except ProviderFailure as f:
                failure = f
            else:
                _record_success(session, resp, now)
                if row is None:
                    row = m.ProviderCache(key=key, provider=PROVIDER_ID, endpoint=endpoint, params=params,
                                          payload=payload, fetched_at=now)
                    session.add(row)
                else:
                    row.payload, row.fetched_at = payload, now
                session.commit()
                return payload, freshness(now, settings, now, True)
        _record_failure(session, failure, now)
        session.commit()
        if row is not None:  # last good result, labelled, with the reason it was not refreshed
            meta = freshness(row.fetched_at, settings, now, False)
            meta["warning"] = {"code": failure.code, "message": failure.message}
            return row.payload, meta
        raise failure


def _median(xs: list[float]) -> float | None:
    return round(statistics.median(xs), 1) if xs else None


def _quartiles(xs: list[float]) -> dict | None:
    if len(xs) < MIN_SAMPLE:
        return None
    q = statistics.quantiles(xs, n=4, method="inclusive")
    return {"p25": round(q[0], 1), "median": round(q[1], 1), "p75": round(q[2], 1),
            "min": round(min(xs), 1), "max": round(max(xs), 1)}


def sample_stats(items: list[dict]) -> dict:
    """Describe the retrieved listings only. Quartiles need at least MIN_SAMPLE values."""
    prices = [i["price_total"] for i in items if i["price_total"] is not None]
    ppm2 = [i["price_per_m2"] for i in items if i["price_per_m2"] is not None]
    areas = [i["living_area"] for i in items if i["living_area"] is not None]
    return {"listings": len(items), "with_price": len(prices), "with_area": len(areas),
            "with_price_per_m2": len(ppm2), "price": _quartiles(prices), "price_per_m2": _quartiles(ppm2),
            "living_area": _quartiles(areas), "min_sample": MIN_SAMPLE,
            "scope": "Retrieved listings only (one page of results); not a market statistic."}


def search(session: Session, settings: Settings, filters: dict, refresh: bool = False) -> dict:
    params = validate_query({"limit": DEFAULT_LIMIT, **filters})

    def fetch(client: RealitniPesClient) -> tuple[dict, Response]:
        items, pagination, resp = client.search(params)
        return {"items": items, "pagination": pagination}, resp

    payload, meta = _cached_call(session, settings, "offers", params, settings.realitni_pes_search_ttl_hours,
                                 refresh, fetch)
    query = {k: v for k, v in params.items() if k != "cursor"}
    return {**payload, "query": query, "page_cursor": params.get("cursor"), "stats": sample_stats(payload["items"]),
            "freshness": meta}


def detail(session: Session, settings: Settings, offer_id: str, refresh: bool = False) -> dict:
    def fetch(client: RealitniPesClient) -> tuple[dict, Response]:
        offer, resp = client.offer(offer_id)
        return {"offer": offer}, resp

    payload, meta = _cached_call(session, settings, "offer", {"id": offer_id}, settings.realitni_pes_detail_ttl_hours,
                                 refresh, fetch)
    return {**payload, "freshness": meta}


def recent_searches(session: Session, settings: Settings, limit: int = 5) -> list[dict]:
    """Searches already in the cache, newest first. No upstream request."""
    now = _now()
    rows = session.scalars(select(m.ProviderCache).where(m.ProviderCache.provider == PROVIDER_ID,
                                                         m.ProviderCache.endpoint == "offers")
                           .order_by(m.ProviderCache.fetched_at.desc()).limit(limit))
    return [{"query": {k: v for k, v in r.params.items() if k != "cursor"}, "page_cursor": r.params.get("cursor"),
             "items": r.payload["items"], "pagination": r.payload["pagination"],
             "stats": sample_stats(r.payload["items"]), "freshness": freshness(r.fetched_at, settings, now, False)}
            for r in rows]


# ---------------------------------------------------------------- rental analysis (asking data)

def gross_yield(annual_rent: float | None, price: float | None) -> float | None:
    """Annual gross rent / purchase price x 100. None when either input is missing or not positive."""
    if annual_rent is None or price is None or annual_rent <= 0 or price <= 0:
        return None
    return round(annual_rent / price * 100, 2)


def rental_analysis(session: Session, settings: Settings, filters: dict, refresh: bool = False) -> dict:
    """Asking rents vs asking sale prices for the same location and filters: two cached searches.

    The yield is a ratio of sample medians of price per m2 (rent x 12 / sale), shown only when both samples
    have at least MIN_SAMPLE listings with a floor area. It is an estimate from advertised prices.
    """
    base = {k: v for k, v in filters.items() if k not in ("offerType", "cursor", "priceMin", "priceMax")}
    base["limit"] = 50
    rent = search(session, settings, {**base, "offerType": "rent"}, refresh)
    sale = search(session, settings, {**base, "offerType": "sale"}, refresh)
    rent_m2 = rent["stats"]["price_per_m2"]
    sale_m2 = sale["stats"]["price_per_m2"]
    estimate = None
    if rent_m2 and sale_m2:
        estimate = {"gross_yield_pct": gross_yield(rent_m2["median"] * 12, sale_m2["median"]),
                    "rent_per_m2_median": rent_m2["median"], "sale_price_per_m2_median": sale_m2["median"],
                    "rent_sample": rent["stats"]["with_price_per_m2"],
                    "sale_sample": sale["stats"]["with_price_per_m2"],
                    "method": "Median asking rent per m2 x 12 / median asking sale price per m2, from the two "
                              "retrieved samples. Advertised prices, not signed leases or completed sales; "
                              "before vacancy, costs and taxes."}
    by_layout = {}
    for it in rent["items"]:
        if it["arrangement"] and it["price_total"] is not None:
            by_layout.setdefault(it["arrangement"], []).append(it["price_total"])
    layouts = [{"arrangement": a, "listings": len(v), "median_rent": _median(v)}
               for a, v in sorted(by_layout.items()) if len(v) >= 3]
    return {"rent": rent, "sale": sale, "estimate": estimate, "by_layout": layouts, "min_sample": MIN_SAMPLE}


__all__ = ["InvalidQuery", "ProviderFailure", "search", "detail", "status", "check_connection", "recent_searches",
           "rental_analysis", "gross_yield", "sample_stats"]
