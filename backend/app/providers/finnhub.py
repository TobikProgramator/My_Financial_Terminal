"""Finnhub market and company news (https://finnhub.io/docs/api; schema from finnhub.io/static/swagger.json).

* ``GET /api/v1/news?category={general,forex,crypto,merger}&minId=N``: latest market news; ``minId`` returns only
  items newer than the last one stored (incremental)
* ``GET /api/v1/company-news?symbol=&from=YYYY-MM-DD&to=YYYY-MM-DD``: North American companies only
* auth: the documented ``X-Finnhub-Token`` header (never the ``token`` URL parameter, so the key is never in a URL)
* fields: id, datetime (unix seconds, UTC), headline, summary, source, url, related (tickers), image, category

Terms (finnhub.io/terms-of-service): plans are for personal use unless agreed otherwise; data may not be
redistributed to third parties without written approval; all data must be deleted when the subscription ends.
So: short retention (``FINNHUB_RETENTION_DAYS``), purged when the key is removed, no full text (the API has
none), and the deployment should stay personal.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

import httpx

from app.providers.base import HttpProvider, NewsRecord, ProviderBundle, ProviderError, SourceInfo
from app.providers.newsutil import article_id, canonical_url, clean_text

API = "https://finnhub.io/api/v1"
CATEGORIES = ("general", "forex", "crypto", "merger")
COMPANY_LOOKBACK_DAYS = 3
MAX_COMPANIES = 10

FINNHUB_SOURCE = SourceInfo(
    id="finnhub",
    name="Finnhub - market and company news",
    kind="vendor",
    is_demo=False,
    freshness="delayed",
    url="https://finnhub.io/",
    license_note="Headlines, the provider's short summary and links from Finnhub, for personal use under Finnhub's "
    "terms; not redistributed. Publication times as reported by Finnhub.",
)
# Finnhub's category -> classifier hint
CATEGORY_HINT = {"forex": "fx", "crypto": "crypto", "merger": "equities", "general": "markets", "company": "equities"}


def normalize(item: dict, category: str) -> NewsRecord | None:
    """A Finnhub news object -> NewsRecord, or None when it lacks a headline or a usable link."""
    if not isinstance(item, dict):
        return None
    headline = clean_text(item.get("headline"))
    url = item.get("url") if isinstance(item.get("url"), str) else None
    canon = canonical_url(url)
    if not headline or not canon:
        return None
    ts = item.get("datetime")
    published = (
        datetime.fromtimestamp(ts, UTC).replace(tzinfo=None) if isinstance(ts, (int, float)) and ts > 0 else None
    )
    related = [t.strip().upper() for t in str(item.get("related") or "").split(",") if t.strip()]
    ext = item.get("id")
    image = (
        item.get("image") if isinstance(item.get("image"), str) and item.get("image", "").startswith("http") else None
    )
    summary = clean_text(item.get("summary"))
    return NewsRecord(
        id=article_id("finnhub", canon),  # keyed by URL: company and market endpoints return the same story
        headline=headline[:300],
        summary=(summary[:497] + "…") if len(summary) > 500 else summary,
        published_at=published,
        published_precision="datetime" if published else "unknown",
        category=category,  # Finnhub's own category; the pipeline derives each category's next minId from it
        source_label=clean_text(item.get("source")) or "Unknown publisher",
        url=url,
        canonical_url=canon,
        companies=related,
        provider="finnhub",
        external_id=str(ext) if isinstance(ext, int) else None,
        image_url=image,  # the URL only; the image is not downloaded or stored
        language="en",
        hints=[CATEGORY_HINT.get(category, "markets")],
    )


class FinnhubNewsProvider(HttpProvider):
    source = FINNHUB_SOURCE
    min_interval_seconds = 1.1  # well under the free plan's per-minute limit

    def __init__(
        self,
        api_key: str,
        last_ids: dict[str, int] | None = None,
        symbols: list[str] | None = None,
        retention_days: int = 14,
        timeout: float = 15.0,
        client: httpx.Client | None = None,
        today: date | None = None,
    ):
        super().__init__(timeout, client)
        self.api_key = api_key
        self.last_ids = last_ids or {}
        self.symbols = (symbols or [])[:MAX_COMPANIES]
        self.retention_days = retention_days
        self.today = today or date.today()

    def _get_json(self, path: str, params: dict) -> list:
        if not self.api_key:
            raise ProviderError("Finnhub: FINNHUB_API_KEY is not set")
        self.limiter.wait()
        try:
            r = self.client.get(f"{API}{path}", params=params, headers={"X-Finnhub-Token": self.api_key})
        except httpx.TimeoutException:
            raise ProviderError(f"Finnhub: timed out ({path})") from None
        except httpx.HTTPError as exc:
            raise ProviderError(f"Finnhub: request failed ({type(exc).__name__}, {path})") from None
        if r.status_code in (401, 403):
            raise ProviderError(
                "Finnhub: the API key was rejected or lacks access to this endpoint "
                f"(HTTP {r.status_code}, {path}); check FINNHUB_API_KEY and your plan."
            )
        if r.status_code == 429:
            raise ProviderError("Finnhub: rate limit reached (HTTP 429); waiting for the next refresh.")
        if r.status_code >= 400:
            raise ProviderError(f"Finnhub: HTTP {r.status_code} for {path}")
        try:
            body = r.json()
        except ValueError:
            raise ProviderError(f"Finnhub: {path} did not return JSON") from None
        if isinstance(body, dict) and body.get("error"):
            raise ProviderError(f"Finnhub: {str(body['error'])[:200]}")
        if not isinstance(body, list):
            raise ProviderError(f"Finnhub: unexpected response shape from {path}")
        return body

    def fetch(self) -> ProviderBundle:
        news: dict[str, NewsRecord] = {}
        notes: list[str] = []
        invalid = 0
        for cat in CATEGORIES:
            params: dict = {"category": cat}
            if self.last_ids.get(cat):
                params["minId"] = self.last_ids[cat]
            try:
                rows = self._get_json("/news", params)
            except ProviderError as exc:
                if "key was rejected" in str(exc) or "rate limit" in str(exc):
                    raise  # every other call would fail the same way
                notes.append(str(exc))
                continue
            for row in rows:
                rec = normalize(row, cat)
                if rec is None:
                    invalid += 1
                elif rec.id not in news:
                    news[rec.id] = rec
        frm = (self.today - timedelta(days=COMPANY_LOOKBACK_DAYS)).isoformat()
        for sym in self.symbols:
            try:
                rows = self._get_json("/company-news", {"symbol": sym, "from": frm, "to": self.today.isoformat()})
            except ProviderError as exc:
                notes.append(str(exc))
                if "rate limit" in str(exc):
                    break
                continue
            for row in rows:
                rec = normalize(row, "company")
                if rec is None:
                    invalid += 1
                    continue
                if sym not in rec.companies:
                    rec.companies.append(sym)
                news.setdefault(rec.id, rec)
        if invalid:
            notes.append(f"{invalid} item(s) without a headline or a valid link skipped")
        if not news and notes:
            raise ProviderError("; ".join(notes))
        return ProviderBundle(
            news=list(news.values()), notes=notes, news_mode="merge", news_retention_days=self.retention_days
        )
