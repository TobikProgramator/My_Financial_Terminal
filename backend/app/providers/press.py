"""Official releases from verified RSS feeds: central banks, the Czech Statistical Office, EU institutions and
regulators.

Every feed below was checked against its live endpoint (October 2026) and is the publisher's own documented
RSS service. Only the headline, the feed's own short description, the publication time and the link are kept:
no full text. Feeds without a timestamp (ČSÚ) give the release day in the title; the day is stored with
precision "date" and no time is invented.

Not integrated: Eurostat's news-release RSS (``cache/RSS/rss_estat_news.xml``) answers but stopped updating
in 2021; Eurostat statistics arrive through its data API instead (``providers/eurostat.py``).

Each group is its own source, so one publisher being down shows as a partial run and never hides the others.
Links to instruments and indicators are the issuer's area of responsibility, a navigation aid, not a claim that
a release moved those markets.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET

import httpx

from app.providers.base import HttpProvider, NewsRecord, ProviderBundle, ProviderError, SourceInfo
from app.providers.newsutil import article_id, canonical_url, clean_text, date_from_title, parse_iso, parse_rfc822

ATOM = "{http://www.w3.org/2005/Atom}"
DC = "{http://purl.org/dc/elements/1.1/}"
PER_FEED = 25
RETENTION_DAYS = 365


@dataclass(frozen=True)
class Feed:
    url: str
    label: str  # publisher
    region: str  # US | EU | CZ | GLOBAL
    instruments: tuple[str, ...] = ()
    indicators: tuple[str, ...] = ()
    hints: tuple[str, ...] = ()  # topic hints for the classifier
    language: str = "en"
    tier: str = "primary"
    date_in_title: bool = False


@dataclass(frozen=True)
class FeedGroup:
    source: SourceInfo
    feeds: tuple[Feed, ...] = field(default_factory=tuple)


def _source(id_: str, name: str, url: str, note: str) -> SourceInfo:
    return SourceInfo(
        id=id_,
        name=name,
        kind="official",
        is_demo=False,
        freshness="delayed",
        url=url,
        license_note=note + " Headline, the feed's own excerpt and a link only; read the original.",
    )


CENTRAL_BANKS = FeedGroup(
    _source(
        "cb_press",
        "Central bank press releases (ECB, Fed, CNB)",
        "https://www.ecb.europa.eu/press/html/index.en.html",
        "Official RSS feeds of the ECB, the Federal Reserve Board and the Czech National Bank.",
    ),
    (
        Feed(
            "https://www.ecb.europa.eu/rss/press.html",
            "European Central Bank",
            "EU",
            ("EURUSD", "DE10Y", "SX5E"),
            ("ECB_DFR", "EA_HICP"),
            ("central_banks",),
        ),
        Feed(
            "https://www.federalreserve.gov/feeds/press_all.xml",
            "Federal Reserve Board",
            "US",
            ("US2Y", "US10Y", "SPX"),
            ("FED_FUNDS", "US_CPI"),
            ("central_banks",),
        ),
        Feed(
            "https://www.cnb.cz/en/.content/rss-feed/rss-feed_tz.xml",
            "Czech National Bank",
            "CZ",
            ("EURCZK",),
            ("CNB_REPO", "CZ_CPI"),
            ("central_banks", "czechia"),
        ),
    ),
)
CZSO = FeedGroup(
    _source(
        "czso_news",
        "Czech Statistical Office releases",
        "https://csu.gov.cz/rss-cs",
        "ČSÚ 'Quick information' RSS (English). The feed gives the release day, not the time.",
    ),
    (
        Feed(
            "https://csu.gov.cz/rss/produkty?kodVlastnostiVystupu=RI&jazyk=EN",
            "Czech Statistical Office",
            "CZ",
            ("EURCZK",),
            ("CZ_CPI", "CZ_GDP", "CZ_UNRATE"),
            ("economic_data", "czechia"),
            date_in_title=True,
        ),
    ),
)
EU_REGULATORS = FeedGroup(
    _source(
        "eu_reg_news",
        "European Commission and ESMA releases",
        "https://ec.europa.eu/commission/presscorner/",
        "Official RSS of the European Commission press corner and the European Securities and Markets Authority.",
    ),
    (
        Feed(
            "https://ec.europa.eu/commission/presscorner/api/rss?language=en",
            "European Commission",
            "EU",
            (),
            (),
            ("policy",),
        ),
        Feed(
            "https://www.esma.europa.eu/rss.xml",
            "European Securities and Markets Authority",
            "EU",
            (),
            (),
            ("regulation",),
        ),
    ),
)
SEC = FeedGroup(
    _source(
        "sec_news",
        "U.S. SEC press releases",
        "https://www.sec.gov/newsroom/press-releases",
        "Official RSS of the U.S. Securities and Exchange Commission.",
    ),
    (
        Feed(
            "https://www.sec.gov/news/pressreleases.rss",
            "U.S. Securities and Exchange Commission",
            "US",
            (),
            (),
            ("regulation",),
        ),
    ),
)
GROUPS = (CENTRAL_BANKS, CZSO, EU_REGULATORS, SEC)
# kept for callers and tests that address the central-bank feeds directly
FEEDS = [
    {"url": f.url, "label": f.label, "instruments": list(f.instruments), "indicators": list(f.indicators)}
    for f in CENTRAL_BANKS.feeds
]
PRESS_SOURCE = CENTRAL_BANKS.source


def _as_feed(feed: Feed | dict) -> Feed:
    if isinstance(feed, Feed):
        return feed
    return next(
        (f for g in GROUPS for f in g.feeds if f.url == feed["url"]),
        Feed(
            feed["url"], feed["label"], "GLOBAL", tuple(feed.get("instruments", ())), tuple(feed.get("indicators", ()))
        ),
    )


def _child(item: ET.Element, *names: str) -> str:
    for n in names:
        node = item.find(n)
        if node is not None:
            if node.text and node.text.strip():
                return node.text
            if node.get("href"):
                return node.get("href") or ""
    return ""


def parse_feed(xml_text: str, feed: Feed | dict) -> list[NewsRecord]:
    """RSS 2.0 or Atom -> normalised records. Items without a title or link are skipped."""
    f = _as_feed(feed)
    try:
        root = ET.fromstring(xml_text.lstrip("﻿").encode())
    except ET.ParseError as exc:
        raise ProviderError(f"{f.label} feed is not valid XML ({exc})") from exc
    items = list(root.iter("item")) or list(root.iter(f"{ATOM}entry"))
    out: list[NewsRecord] = []
    for item in items:
        title = clean_text(_child(item, "title", f"{ATOM}title"))
        raw_link = clean_text(_child(item, "link", f"{ATOM}link"))
        link = raw_link.replace("europa.eu//", "europa.eu/")
        if not title or not link:
            continue
        precision = "datetime"
        published = parse_rfc822(_child(item, "pubDate")) or parse_iso(
            _child(item, f"{DC}date", f"{ATOM}published", f"{ATOM}updated")
        )
        if f.date_in_title:
            day, rest = date_from_title(title)
            title = rest or title
            if published is None and day is not None:
                published, precision = day, "date"
        if published is None:
            precision = "unknown"
        summary = clean_text(_child(item, "description", f"{ATOM}summary"))
        if summary == title or summary.startswith(title):
            summary = summary[len(title) :].strip(" -–:") if summary.startswith(title) else ""
        canon = canonical_url(link)
        guid = clean_text(_child(item, "guid", f"{ATOM}id"))
        cats = [clean_text(c.text) for c in item.findall("category") if c.text]
        out.append(
            NewsRecord(
                # keyed by canonical URL so the same release keeps its id across fetches (and the legacy cb- prefix)
                id=("cb-" + hashlib.sha1(raw_link.encode()).hexdigest()[:16])
                if f in CENTRAL_BANKS.feeds
                else article_id("rss", canon or guid or link),
                headline=title[:300],
                summary=(summary[:497] + "…") if len(summary) > 500 else summary,
                published_at=published,
                published_precision=precision,
                category="rates" if "central_banks" in f.hints else "macro",
                source_label=f.label,
                url=link,
                canonical_url=canon,
                related_instruments=list(f.instruments),
                related_indicators=list(f.indicators),
                author=clean_text(_child(item, f"{DC}creator", f"{ATOM}author/{ATOM}name")) or None,
                language=f.language,
                regions=[f.region],
                provider="rss",
                external_id=(guid or None) if guid and len(guid) <= 64 else None,
                source_tier=f.tier,
                hints=[*f.hints, *cats],
            )
        )
        if len(out) >= PER_FEED:
            break
    return out


class FeedNewsProvider(HttpProvider):
    """One group of official feeds. A feed that fails is reported; the others still deliver."""

    def __init__(self, group: FeedGroup = CENTRAL_BANKS, timeout: float = 20.0, client: httpx.Client | None = None):
        self.source = group.source
        super().__init__(timeout, client)
        self.group = group

    def fetch(self) -> ProviderBundle:
        news: list[NewsRecord] = []
        errors = []
        for feed in self.group.feeds:
            try:
                news += parse_feed(self.get(feed.url).text, feed)
            except ProviderError as exc:
                errors.append(f"{feed.label} unavailable ({exc})")
        if not news:
            raise ProviderError("; ".join(errors) or "no items in any feed")
        seen, unique = set(), []
        for n in news:
            if n.id not in seen:
                seen.add(n.id)
                unique.append(n)
        return ProviderBundle(news=unique, notes=errors, news_mode="merge", news_retention_days=RETENTION_DAYS)


class PressReleaseProvider(FeedNewsProvider):
    """Central banks: ECB, Federal Reserve Board, Czech National Bank."""

    source = CENTRAL_BANKS.source
    group_def = CENTRAL_BANKS

    def __init__(self, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(self.group_def, timeout, client)


class CZSOReleaseProvider(PressReleaseProvider):
    source = CZSO.source
    group_def = CZSO


class EURegulatorReleaseProvider(PressReleaseProvider):
    source = EU_REGULATORS.source
    group_def = EU_REGULATORS


class SECReleaseProvider(PressReleaseProvider):
    source = SEC.source
    group_def = SEC


OFFICIAL_PROVIDERS = (PressReleaseProvider, CZSOReleaseProvider, EURegulatorReleaseProvider, SECReleaseProvider)
