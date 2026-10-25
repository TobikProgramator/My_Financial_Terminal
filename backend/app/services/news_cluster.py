"""Story clustering: group reports of the same development and tell copies from independent coverage.

Two articles from the last ``WINDOW_HOURS`` belong to the same story when:

* their canonical URLs are equal (the same article fetched twice or through two providers), or
* their normalised headlines are near-identical (Jaccard >= ``SAME``), or
* their headlines are similar (Jaccard >= ``RELATED``) **and** they share a linked instrument, company or
  indicator, and were published within ``MAX_GAP_HOURS`` of each other.

Sharing a company alone never merges two stories: different developments about the same company stay apart.

Within a story the earliest article is the ``primary``; a later one is a ``copy`` when it is the same URL, comes
from an aggregator that republishes others, or repeats the primary's excerpt word for word; ``commentary`` when
its headline is framed as analysis or opinion; otherwise ``follow_up``. Only primaries, follow-ups and
commentary from distinct publishers count as independent coverage, so syndicated copies never pass for
corroboration.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import UTC, datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import models as m
from app.services.news_classify import AGGREGATORS

WINDOW_HOURS = 96
MAX_GAP_HOURS = 48
SAME = 0.75
RELATED = 0.45
STOP = set(
    """a an the and or of to in on for at by with from as is are was were be been it its this that these those
after before over under into about amid than new says said will would could may might not no up down more less
what why how who when where which vs""".split()
)
COMMENTARY = re.compile(
    r"\b(analysis|opinion|commentary|explainer|what (it|this) means|why|how to|column|preview|"
    r"takeaways|q&a|podcast|explained|outlook|view:)\b",
    re.I,
)


def tokens(headline: str) -> frozenset[str]:
    s = unicodedata.normalize("NFKD", headline.lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    words = re.findall(r"[a-z0-9]+(?:\.[0-9]+)?", s)
    return frozenset(w for w in words if w not in STOP and len(w) > 1)


def jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def _when(n: m.NewsItem) -> datetime | None:
    return n.published_at or n.first_seen_at


def _entities(n: m.NewsItem) -> set[str]:
    return set(n.related_instruments or []) | {c.upper() for c in (n.companies or [])} | set(n.related_indicators or [])


def same_story(a: m.NewsItem, b: m.NewsItem, ta: frozenset[str], tb: frozenset[str]) -> bool:
    if a.canonical_url and a.canonical_url == b.canonical_url:
        return True
    wa, wb = _when(a), _when(b)
    if wa and wb and abs((wa - wb).total_seconds()) > MAX_GAP_HOURS * 3600:
        return False
    sim = jaccard(ta, tb)
    if sim >= SAME:
        return True
    # editorial entities only: issuer-area links attached to every release of a feed are not evidence
    shared = (set(a.companies or []) & set(b.companies or [])) | (
        (set(a.related_instruments or []) & set(b.related_instruments or []))
        if a.provider != "rss" and b.provider != "rss"
        else set()
    )
    return sim >= RELATED and bool(shared)


def role(primary: m.NewsItem, n: m.NewsItem) -> str:
    if n.id == primary.id:
        return "primary"
    if (
        (n.canonical_url and n.canonical_url == primary.canonical_url)
        or n.source_label.strip().lower() in AGGREGATORS
        or (n.summary and n.summary == primary.summary)
    ):
        return "copy"
    if COMMENTARY.search(n.headline):
        return "commentary"
    return "follow_up"


def recluster(session: Session, now: datetime | None = None) -> int:
    """Recompute clusters for recent articles; returns the number of multi-article stories."""
    now = now or datetime.now(UTC).replace(tzinfo=None)
    since = now - timedelta(hours=WINDOW_HOURS)
    rows = list(
        session.scalars(
            select(m.NewsItem).where(or_(m.NewsItem.published_at >= since, m.NewsItem.first_seen_at >= since))
        )
    )
    rows.sort(key=lambda n: (_when(n) or now, n.id))
    toks = {n.id: tokens(n.headline) for n in rows}
    parent = {n.id: n.id for n in rows}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i, a in enumerate(rows):
        for b in rows[i + 1 :]:
            if find(a.id) != find(b.id) and same_story(a, b, toks[a.id], toks[b.id]):
                parent[find(b.id)] = find(a.id)
    groups: dict[str, list[m.NewsItem]] = {}
    for n in rows:
        groups.setdefault(find(n.id), []).append(n)
    multi = 0
    tier_rank = {"primary": 0, "established": 1, "specialist": 2, "unrated": 3, "aggregator": 4}
    for members in groups.values():
        members.sort(key=lambda n: (_when(n) or now, tier_rank.get(n.source_tier or "unrated", 3), n.id))
        primary = members[0]
        for n in members:
            n.cluster_id = primary.id
            n.story_role = role(primary, n)
        multi += len(members) > 1
    session.flush()
    return multi


def independent_publishers(members: list[m.NewsItem]) -> list[str]:
    """Distinct publishers that reported the story themselves (copies and aggregators excluded)."""
    seen: list[str] = []
    for n in members:
        name = n.source_label.strip()
        if n.story_role != "copy" and name.lower() not in AGGREGATORS and name not in seen:
            seen.append(name)
    return seen
