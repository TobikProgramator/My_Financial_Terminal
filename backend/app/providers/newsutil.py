"""Helpers shared by news adapters: canonical URLs, stable ids, publication-time parsing."""

from __future__ import annotations

import hashlib
import html
import re
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

TAG = re.compile(r"<[^>]+>")
TRACKING = re.compile(r"^(utm_|mc_|fbclid$|gclid$|cmpid$|ref$|src$|ito$|guccounter$|guce_)", re.I)
DMY_PREFIX = re.compile(r"^\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s+")  # "23. 10. 2026 Title" (ČSÚ)


def clean_text(s: str | None) -> str:
    """Strip markup and entities, collapse whitespace."""
    if not s:
        return ""
    return " ".join(html.unescape(TAG.sub(" ", html.unescape(s))).split())


def canonical_url(url: str | None) -> str | None:
    """Comparable form of a link: https, lower-case host without www, no tracking parameters, fragment or
    trailing slash, duplicate slashes collapsed. The original link is kept separately for display."""
    if not url:
        return None
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    host = parts.netloc.lower().removeprefix("www.")
    path = re.sub(r"/{2,}", "/", parts.path).rstrip("/") or "/"
    query = urlencode(
        sorted((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not TRACKING.match(k))
    )
    return urlunsplit(("https", host, path, query, ""))


def article_id(provider: str, key: str) -> str:
    """Stable id from the provider and its own identifier (or the canonical URL): the same article fetched
    again maps to the same row."""
    return f"{provider[:8]}-" + hashlib.sha1(key.encode()).hexdigest()[:20]


def parse_rfc822(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        d = parsedate_to_datetime(s.strip())
    except (TypeError, ValueError, IndexError):
        return None
    if d.tzinfo is None:
        return None  # a time without a zone is not a known instant
    return d.astimezone(UTC).replace(tzinfo=None)


def parse_iso(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        d = datetime.fromisoformat(s.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        return None
    return d.astimezone(UTC).replace(tzinfo=None)


def date_from_title(title: str) -> tuple[datetime | None, str]:
    """ČSÚ feeds carry no pubDate; the release day is the title prefix. Returns (day at 00:00, title rest).
    The day is known, the time is not: callers mark the precision as "date"."""
    m = DMY_PREFIX.match(title)
    if not m:
        return None, title
    d, mo, y = (int(x) for x in m.groups())
    try:
        return datetime(y, mo, d), title[m.end() :].strip()
    except ValueError:
        return None, title
