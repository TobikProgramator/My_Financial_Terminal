"""Realitní pes API: Czech property listings, deduplicated across portals (asking prices, not transactions).

Verified against the provider's OpenAPI spec (``GET https://api.realitni-pes.cz/openapi.json``, v1.0.0):

* ``GET /v1/offers``          search; cursor paged (``pagination.nextCursor`` / ``hasMore``), max 50 per page
* ``GET /v1/offers/{id}``     detail, adds ``portalLinks`` and per-portal ``priceHistory``
* ``GET /v1/me``              token, plan and monthly usage

Every authenticated request, including each page and ``/v1/me``, counts against a small monthly quota
(10 to 1,000 requests depending on the plan). Responses carry ``X-RateLimit-Limit``, ``-Remaining`` and
``-Reset``. Unknown query parameters are rejected (400), so queries are validated here first and never
sent when invalid. The token goes in the ``Authorization`` header only, never in the URL, and never
appears in errors or logs.

This module does HTTP, validation, error classification and normalisation. Caching, request
de-duplication and quota bookkeeping live in ``services/listings.py``.
"""

from __future__ import annotations

import logging
import random
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from urllib.parse import quote

import httpx

log = logging.getLogger("fi.realitnipes")

PROVIDER_ID = "realitni_pes"
PROVIDER_NAME = "Realitní pes"
DEFAULT_BASE_URL = "https://api.realitni-pes.cz"

OFFER_TYPES = ("sale", "rent", "exchange", "auction")
PROPERTY_TYPES = ("apartment", "house", "commercial", "other", "land")
SUBTYPES = ("family", "villa", "cottage", "holiday", "planned", "farm", "historical", "office", "warehouse",
            "production", "shopping_space", "accommodation", "restaurant", "agricultural", "building",
            "garage_full", "garage_space", "mobile_home", "wine_cellar", "attic", "housing", "commercial",
            "meadow", "forest", "fishpond", "orchard", "garden", "other")
ARRANGEMENTS = ("1+0", "1+1", "1+kk", "2+0", "2+1", "2+kk", "3+0", "3+1", "3+kk", "4+0", "4+1", "4+kk", "5+0",
                "5+1", "5+kk", "6+0", "6+1", "6+kk", "7+0", "7+1", "7+kk", "6++", "other")
EQUIPMENT = ("full", "none", "partial")
OWNERSHIP = ("private", "communal", "local", "state", "other")
PROPERTY_STATES = ("very_good", "good", "bad", "in_construction", "in_planning", "newly_constructed",
                   "development_project", "before_renovation", "after_renovation", "for_demolition")
BUILDING_TYPES = ("brick", "panel", "wood", "eco", "skeleton", "mix", "assemble", "stone")

ENUMS: dict[str, tuple[str, ...]] = {
    "offerType": OFFER_TYPES, "type": PROPERTY_TYPES, "subtype": SUBTYPES, "arrangement": ARRANGEMENTS,
    "equipment": EQUIPMENT, "ownership": OWNERSHIP, "propertyState": PROPERTY_STATES, "buildingType": BUILDING_TYPES,
}
# numeric parameter -> (minimum, maximum) accepted here (the provider documents only the radius maximum)
NUMBERS: dict[str, tuple[float, float]] = {
    "priceMin": (0, 1e10), "priceMax": (0, 1e10), "livingAreaMin": (0, 1e5), "livingAreaMax": (0, 1e5),
    "landAreaMin": (0, 1e8), "landAreaMax": (0, 1e8), "floorMin": (-5, 200), "floorMax": (-5, 200),
    "floorCountMin": (0, 200), "floorCountMax": (0, 200), "lat": (-90, 90), "lng": (-180, 180),
    "radiusMeters": (100, 100_000),
}
TEXTS = ("district", "neighborhood", "address")
RANGES = [("priceMin", "priceMax"), ("livingAreaMin", "livingAreaMax"), ("landAreaMin", "landAreaMax"),
          ("floorMin", "floorMax"), ("floorCountMin", "floorCountMax")]
SORT_RE = re.compile(r"^-?(?:firstSeenAt|lastChangedAt)(?:,-?(?:firstSeenAt|lastChangedAt))?$")
OFFER_ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
MAX_LIMIT = 50

FEATURES = ("garden", "storage", "balcony", "loggia", "terrace", "garage", "elevator", "parking", "barrierFree",
            "swimmingPool")


class InvalidQuery(ValueError):
    """The query would be rejected by the provider; it is never sent (and so costs no quota)."""

    def __init__(self, problems: list[tuple[str, str]]):
        self.problems = problems
        super().__init__("; ".join(f"{p}: {m}" for p, m in problems))


@dataclass
class ProviderFailure(Exception):
    """A classified failure. ``message`` is safe to show to a user: it never contains the token."""

    code: str  # unauthorized | forbidden | plan_limit | not_found | invalid_request | quota_exceeded |
    # query_timeout | provider_error | timeout | network | malformed | not_configured | reserve_reached
    message: str
    status: int | None = None
    request_id: str | None = None
    retryable: bool = False

    def __str__(self) -> str:
        return self.message


@dataclass
class Quota:
    limit: int | None = None
    remaining: int | None = None
    reset_at: datetime | None = None


@dataclass
class Response:
    body: dict
    quota: Quota
    request_id: str | None = None
    attempts: int = 1


ERROR_CODES = {
    "unauthorized": "unauthorized", "forbidden": "forbidden", "plan-limit-exceeded": "plan_limit",
    "not-found": "not_found", "invalid-request": "invalid_request", "payload-too-large": "invalid_request",
    "quota-exceeded": "quota_exceeded", "query-timeout": "query_timeout", "internal-error": "provider_error",
}
STATUS_CODES = {400: "invalid_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
                429: "quota_exceeded", 504: "query_timeout"}
FRIENDLY = {
    "unauthorized": "Realitní pes rejected the API token (missing, unknown or revoked). Check REALITNI_PES_API_TOKEN.",
    "forbidden": "The Realitní pes token is not allowed to make this request.",
    "plan_limit": "This request needs a higher Realitní pes plan (for example, listing history).",
    "not_found": "Realitní pes has no such listing, or it is outside your plan's history window.",
    "quota_exceeded": "The monthly Realitní pes request quota is used up. It resets on the 1st of the month (UTC).",
    "query_timeout": "Realitní pes stopped the search after 10 seconds. Narrow the area or add filters.",
    "provider_error": "Realitní pes reported an internal error. Try again later.",
    "timeout": "Realitní pes did not respond in time.",
    "network": "Realitní pes could not be reached.",
    "malformed": "Realitní pes returned a response this application could not read.",
}
RETRY_STATUS = {500, 502, 503}  # transient server-side failures (not counted against the quota)


def _parse_int(v: str | None) -> int | None:
    try:
        return int(float(v)) if v not in (None, "") else None
    except ValueError:
        return None


def parse_quota(headers: httpx.Headers) -> Quota:
    reset = headers.get("X-RateLimit-Reset")
    reset_at = None
    if reset:
        n = _parse_int(reset)
        try:  # documented as a reset time: accept epoch seconds or an ISO timestamp
            reset_at = datetime.fromtimestamp(n, UTC).replace(tzinfo=None) if n and n > 1_000_000_000 else \
                datetime.fromisoformat(reset.replace("Z", "+00:00")).replace(tzinfo=None)
        except (ValueError, OSError, OverflowError):
            reset_at = None
    return Quota(_parse_int(headers.get("X-RateLimit-Limit")), _parse_int(headers.get("X-RateLimit-Remaining")),
                 reset_at)


def validate_query(params: dict) -> dict[str, str]:
    """Check a search against the documented parameters; return it ready to send (strings, no blanks)."""
    problems: list[tuple[str, str]] = []
    out: dict[str, str] = {}
    known = set(ENUMS) | set(NUMBERS) | set(TEXTS) | {"sort", "limit", "cursor", "includeInactive"}
    for k, v in params.items():
        if v is None or v == "":
            continue
        if k not in known:
            problems.append((k, "not a supported filter"))
        elif k in ENUMS:
            if str(v) not in ENUMS[k]:
                problems.append((k, f"must be one of {', '.join(ENUMS[k])}"))
            else:
                out[k] = str(v)
        elif k in NUMBERS:
            try:
                x = float(v)
            except (TypeError, ValueError):
                problems.append((k, "must be a number"))
                continue
            lo, hi = NUMBERS[k]
            if not lo <= x <= hi:
                problems.append((k, f"must be between {lo:g} and {hi:g}"))
            else:
                out[k] = f"{x:g}" if x != int(x) else str(int(x))
        elif k in TEXTS:
            s = str(v).strip()
            if not 1 <= len(s) <= 120:
                problems.append((k, "must be 1-120 characters"))
            else:
                out[k] = s
        elif k == "sort":
            if not SORT_RE.match(str(v)):
                problems.append((k, "must be firstSeenAt or lastChangedAt, optionally prefixed with -"))
            else:
                out[k] = str(v)
        elif k == "limit":
            try:
                n = int(v)
            except (TypeError, ValueError):
                n = 0
            if not 1 <= n <= MAX_LIMIT:
                problems.append((k, f"must be 1-{MAX_LIMIT}"))
            else:
                out[k] = str(n)
        elif k == "cursor":
            s = str(v)
            if len(s) > 4000:
                problems.append((k, "too long"))
            else:
                out[k] = s  # opaque: passed back unchanged
        elif k == "includeInactive":
            if str(v).lower() == "true":
                out[k] = "true"
    for lo, hi in RANGES:
        if lo in out and hi in out and float(out[lo]) > float(out[hi]):
            problems.append((lo, f"must not exceed {hi}"))
    if ("lat" in out) != ("lng" in out):
        problems.append(("lat", "lat and lng must be sent together"))
    if "address" in out and "lat" in out:
        problems.append(("address", "use either address or lat/lng, not both"))
    if "radiusMeters" in out and not ("address" in out or "lat" in out):
        problems.append(("radiusMeters", "needs an address or lat/lng"))
    if problems:
        raise InvalidQuery(problems)
    return out


def _num(v) -> float | None:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _pos(v) -> float | None:
    """Prices and areas: a missing value and a zero placeholder are both 'not stated', never 0."""
    x = _num(v)
    return x if x is not None and x > 0 else None


def _str(v) -> str | None:
    return v if isinstance(v, str) and v.strip() else None


def normalize_offer(raw: dict) -> dict:
    """Provider record -> internal listing. Raises ProviderFailure('malformed') when a required field is bad."""
    if not isinstance(raw, dict):
        raise ProviderFailure("malformed", FRIENDLY["malformed"])
    oid, first, changed = raw.get("id"), raw.get("firstSeenAt"), raw.get("lastChangedAt")
    if not isinstance(oid, str) or not isinstance(first, str) or not isinstance(changed, str) \
            or not isinstance(raw.get("isLive"), bool) or "location" not in raw:
        raise ProviderFailure("malformed", FRIENDLY["malformed"] + " (a listing lacks id, dates or status)")
    loc = raw.get("location") if isinstance(raw.get("location"), dict) else None
    price, area = _pos(raw.get("priceTotal")), _pos(raw.get("livingArea"))
    offer_type = _str(raw.get("offerType"))
    stated_price = raw.get("priceTotal")
    return {
        "id": oid,
        "title": _str(raw.get("title")),
        "offer_type": offer_type,
        "type": _str(raw.get("type")),
        "subtype": _str(raw.get("subtype")),
        "arrangement": _str(raw.get("arrangement")),
        "price_total": price,
        # why a price is missing: absent from every portal, or published as zero ("price on request")
        "price_note": None if price is not None else ("listed as 0" if _num(stated_price) == 0 else "not published"),
        "living_area": area,
        "land_area": _pos(raw.get("landArea")),
        # CZK per m2 for a sale; CZK per m2 per month for a rent. Only when both inputs are stated.
        "price_per_m2": round(price / area, 1) if price is not None and area is not None else None,
        "floor": _num(raw.get("floor")),
        "floor_count": _num(raw.get("floorCount")),
        "city": _str(raw.get("city")),
        "district": _str(raw.get("district")),
        "neighborhood": _str(raw.get("neighborhood")),
        "region": _str(raw.get("region")),
        "street": _str(raw.get("street")),
        "address": _str(raw.get("address")),
        "postal_code": _str(raw.get("postalCode")),
        "lat": _num(loc.get("lat")) if loc else None,
        "lng": _num(loc.get("lng")) if loc else None,
        "property_state": _str(raw.get("propertyState")),
        "ownership": _str(raw.get("ownership")),
        "building_type": _str(raw.get("buildingType")),
        "equipment": _str(raw.get("equipment")),
        "energy_class": _str(raw.get("energyClass")),
        "heating_source": _str(raw.get("heatingSource")),
        "features": [f for f in FEATURES if raw.get(f) is True],
        "first_seen_at": first,
        "last_changed_at": changed,
        "is_live": raw["isLive"],
    }


def normalize_detail(raw: dict) -> dict:
    out = normalize_offer(raw)
    links, history = raw.get("portalLinks"), raw.get("priceHistory")
    if not isinstance(links, list) or not isinstance(history, list):
        raise ProviderFailure("malformed", FRIENDLY["malformed"] + " (detail lacks portal links or price history)")
    out["description"] = _str(raw.get("description"))
    out["portal_links"] = [{"site_id": x.get("siteId"), "url": _str(x.get("url")), "is_live": x.get("isLive") is True,
                            "first_seen_at": x.get("firstSeenAt")} for x in links if isinstance(x, dict)]
    out["price_history"] = [
        {"site_id": s.get("siteId"),
         "points": [{"at": p["at"], "price": p["priceTotal"]} for p in s.get("points") or []
                    if isinstance(p, dict) and isinstance(p.get("at"), str) and _pos(p.get("priceTotal"))]}
        for s in history if isinstance(s, dict)]
    return out


def parse_page(body: dict) -> tuple[list[dict], dict]:
    data, pag = body.get("data"), body.get("pagination")
    if not isinstance(data, list) or not isinstance(pag, dict) or not isinstance(pag.get("hasMore"), bool):
        raise ProviderFailure("malformed", FRIENDLY["malformed"] + " (no data/pagination)")
    cursor = pag.get("nextCursor")
    if cursor is not None and not isinstance(cursor, str):
        raise ProviderFailure("malformed", FRIENDLY["malformed"] + " (bad cursor)")
    items = [normalize_offer(x) for x in data]
    return items, {"has_more": pag["hasMore"] and cursor is not None, "next_cursor": cursor if pag["hasMore"] else None,
                   "count": len(items), "limit": _num(pag.get("limit"))}


def parse_me(body: dict) -> dict:
    try:
        plan, usage = body["plan"], body["usage"]
        return {"plan_id": str(plan["id"]), "plan_name": str(plan["name"]),
                "requests_per_month": int(plan["requestsPerMonth"]), "history_months": int(plan["historyMonths"]),
                "requests_used": int(usage["requestsUsed"]), "requests_remaining": int(usage["requestsRemaining"]),
                "resets_at": str(usage["resetsAt"]), "token_prefix": str(body.get("token", {}).get("prefix", ""))}
    except (KeyError, TypeError, ValueError) as exc:
        raise ProviderFailure("malformed", FRIENDLY["malformed"] + f" (/v1/me: {type(exc).__name__})") from exc


@dataclass
class RealitniPesClient:
    token: str
    base_url: str = DEFAULT_BASE_URL
    timeout: float = 15.0
    max_retries: int = 2
    backoff_seconds: float = 0.5
    client: httpx.Client | None = None
    sleep: Callable[[float], None] = time.sleep
    jitter: Callable[[], float] = random.random
    calls: int = field(default=0, init=False)  # upstream HTTP attempts made by this client

    def _http(self) -> httpx.Client:
        if self.client is None:
            self.client = httpx.Client(timeout=self.timeout, headers={"Accept": "application/json",
                                                                       "User-Agent": "ts-financial-intelligence/0.2"})
        return self.client

    def request(self, path: str, params: dict[str, str] | None = None) -> Response:
        if not self.token:
            raise ProviderFailure("not_configured", "Realitní pes is not configured: set REALITNI_PES_API_TOKEN "
                                                    "in backend/.env and restart the API.")
        headers = {"Authorization": f"Bearer {self.token}"}
        attempt = 0
        while True:
            attempt += 1
            self.calls += 1
            try:
                r = self._http().get(f"{self.base_url}{path}", params=params or None, headers=headers,
                                     timeout=self.timeout)
            except httpx.TimeoutException:
                failure = ProviderFailure("timeout", FRIENDLY["timeout"], retryable=True)
            except httpx.TransportError as exc:
                failure = ProviderFailure("network", f"{FRIENDLY['network']} ({type(exc).__name__})", retryable=True)
            else:
                if r.status_code == 200:
                    try:
                        body = r.json()
                    except ValueError as exc:
                        raise ProviderFailure("malformed", FRIENDLY["malformed"], 200,
                                              r.headers.get("X-Request-Id")) from exc
                    if not isinstance(body, dict):
                        raise ProviderFailure("malformed", FRIENDLY["malformed"], 200, r.headers.get("X-Request-Id"))
                    return Response(body, parse_quota(r.headers), r.headers.get("X-Request-Id"), attempt)
                failure = self._classify(r)
            log.warning("Realitní pes %s %s: %s (attempt %d)", path, failure.status, failure.code, attempt)
            if not failure.retryable or attempt > self.max_retries:
                raise failure
            # exponential backoff with full jitter; bounded by max_retries
            self.sleep(self.backoff_seconds * (2 ** (attempt - 1)) * (0.5 + self.jitter()))

    def _classify(self, r: httpx.Response) -> ProviderFailure:
        rid = r.headers.get("X-Request-Id")
        try:
            err = r.json().get("error") or {}
        except (ValueError, AttributeError):
            err = {}
        code = ERROR_CODES.get(err.get("code", "")) or STATUS_CODES.get(r.status_code) or "provider_error"
        if r.status_code == 429 and err.get("code") not in (None, "quota-exceeded"):
            code = "quota_exceeded"
        msg = err.get("message") if isinstance(err.get("message"), str) else None
        if code == "invalid_request" and isinstance(err.get("details"), list):
            parts = [f"{d.get('path')}: {d.get('message')}" for d in err["details"] if isinstance(d, dict)]
            msg = "; ".join(parts) or msg
        text = FRIENDLY.get(code, "Realitní pes request failed.")
        if msg and code in ("invalid_request", "query_timeout", "plan_limit", "forbidden"):
            text = f"{text} Provider says: {msg[:300]}" if code != "invalid_request" else f"Invalid search: {msg[:300]}"
        if self.token and self.token in text:  # the provider never echoes it, but never risk it
            text = text.replace(self.token, "***")
        return ProviderFailure(code, text, r.status_code, rid, retryable=r.status_code in RETRY_STATUS)

    def search(self, params: dict[str, str]) -> tuple[list[dict], dict, Response]:
        resp = self.request("/v1/offers", params)
        items, pagination = parse_page(resp.body)
        return items, pagination, resp

    def offer(self, offer_id: str) -> tuple[dict, Response]:
        if not OFFER_ID_RE.match(offer_id):
            raise InvalidQuery([("offerId", "not a valid listing id")])
        resp = self.request(f"/v1/offers/{quote(offer_id, safe='')}")
        return normalize_detail(resp.body), resp

    def me(self) -> tuple[dict, Response]:
        resp = self.request("/v1/me")
        return parse_me(resp.body), resp
