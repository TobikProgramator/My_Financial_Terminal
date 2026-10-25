"""Relevance ranking for the intelligence feed. Transparent: every score comes with its parts.

    score = 100 x sum(weight_k x component_k),   each component in [0, 1]

recency (0.30)
    0.5 ^ (age / 18 h) from the publisher's time. Unknown time: 0.25 x the decay since first retrieval.
importance (0.20)
    Topic base (central banks 1.0 ... crypto 0.5), +0.2 for decision words (cut, hike, default, merger ...);
    capped at 0.45 for speeches, interviews, remarks and minor statistical releases (harvest, tourism ...).
reliability (0.10)
    Source tier: primary 1.0, established 0.8, specialist 0.6, aggregator 0.45, unrated 0.4.
market link (0.10)
    1.0 the story itself names tracked instruments or companies; 0.7 only the issuer-area links an official
    feed attaches; 0.6 a market topic; 0.2 otherwise.
user relevance (0.15)
    1.0 mentions a watched instrument; 0.7 a followed topic or region; 0 otherwise or nothing followed.
event proximity (0.05)
    1.0 when a linked indicator has a scheduled release within 2 days.
corroboration (0.05)
    Independent publishers beyond the first: one more 0.5, two or more 1.0 (copies never count).
novelty (0.05)
    1.0 the first report of a story; 0.5 a follow-up; 0.25 commentary.

Popularity is not an input. The score orders stories by likely relevance to financial research; it does not
predict market moves.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from app.services.news_classify import IMPORTANT, TIER_WEIGHT, TOPIC_IMPORTANCE

LOW_SIGNAL = re.compile(r"\b(interview|speech|remarks|keynote|podcast|blog|panel|address|fireside|welcome|"
                        r"lecture|conference|harvest|tourism|accommodation|census|library|award)\b", re.I)

WEIGHTS = {"recency": 0.30, "importance": 0.20, "reliability": 0.10, "market": 0.10, "user": 0.15, "event": 0.05,
           "corroboration": 0.05, "novelty": 0.05}
HALF_LIFE_HOURS = 18.0
UNKNOWN_TIME_FACTOR = 0.25
MARKET_TOPICS = {"global_markets", "equities_earnings", "central_banks", "inflation_data", "commodities_energy", "fx",
                 "crypto", "real_estate"}
BREAKING_HOURS = 2.0


@dataclass
class UserContext:
    watched: set[str] = field(default_factory=set)
    topics: set[str] = field(default_factory=set)
    regions: set[str] = field(default_factory=set)
    prioritise_watchlist: bool = True
    upcoming_indicators: set[str] = field(default_factory=set)  # releases within 2 days


def importance(topics: list[str], headline: str) -> float:
    base = max((TOPIC_IMPORTANCE.get(t, 0.4) for t in topics), default=0.3)
    value = min(1.0, base + (0.2 if IMPORTANT.search(headline) else 0.0))
    if LOW_SIGNAL.search(headline) and not IMPORTANT.search(headline):
        value = min(value, 0.45)
    return round(value, 3)


def recency(published_at: datetime | None, first_seen: datetime | None, now: datetime) -> float:
    if published_at is not None:
        age_h = max(0.0, (now - published_at).total_seconds() / 3600)
        return round(0.5 ** (age_h / HALF_LIFE_HOURS), 4)
    if first_seen is not None:  # never treat an undated item as fresh: it may be old news retrieved now
        age_h = max(0.0, (now - first_seen).total_seconds() / 3600)
        return round(UNKNOWN_TIME_FACTOR * 0.5 ** (age_h / HALF_LIFE_HOURS), 4)
    return 0.0


def score(*, headline: str, topics: list[str], regions: list[str], instruments: list[str], indicators: list[str],
          tier: str | None, published_at: datetime | None, first_seen: datetime | None, role: str | None,
          independent: int, user: UserContext, now: datetime, editorial_entities: bool = True) -> dict:
    parts = {
        "recency": recency(published_at, first_seen, now),
        "importance": importance(topics, headline),
        "reliability": TIER_WEIGHT.get(tier or "unrated", 0.4),
        "market": (1.0 if editorial_entities else 0.7) if (instruments or indicators)
        else 0.6 if set(topics) & MARKET_TOPICS else 0.2,
        "user": (1.0 if user.prioritise_watchlist and set(instruments) & user.watched
                 else 0.7 if (set(topics) & user.topics or set(regions) & user.regions) else 0.0),
        "event": 1.0 if set(indicators) & user.upcoming_indicators else 0.0,
        "corroboration": 0.0 if independent <= 1 else 0.5 if independent == 2 else 1.0,
        "novelty": {"primary": 1.0, "follow_up": 0.5, "commentary": 0.25, "copy": 0.1}.get(role or "primary", 1.0),
    }
    total = round(100 * sum(WEIGHTS[k] * v for k, v in parts.items()), 1)
    return {"score": total, "parts": parts, "weights": WEIGHTS}


def is_breaking(published_at: datetime | None, imp: float, tier: str | None, now: datetime) -> bool:
    """A recent, important report from a primary or established source; most stories are not breaking."""
    if published_at is None:
        return False
    age_h = (now - published_at).total_seconds() / 3600
    return 0 <= age_h <= BREAKING_HOURS and imp >= 0.9 and (tier in ("primary", "established"))
