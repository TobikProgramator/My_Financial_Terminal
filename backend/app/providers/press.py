"""Central-bank press releases from official RSS feeds (ECB, Federal Reserve, Czech National Bank).

These are genuine news items with original links. Only the headline, a short excerpt where the feed
provides one, the publication time (stored in UTC) and the link are kept. No full text, no invented
summaries, no computed facts and no analysis. Each item is tied to the instruments and indicators of the
issuing central bank's currency area. That link is a navigation aid, not a claim that the release moved
those markets.
"""

from __future__ import annotations

import hashlib
import html
import re
from datetime import UTC
from email.utils import parsedate_to_datetime
from xml.etree import ElementTree as ET

import httpx

from app.providers.base import HttpProvider, NewsRecord, ProviderBundle, ProviderError, SourceInfo

PRESS_SOURCE = SourceInfo(
    id="cb_press",
    name="Central bank press releases (ECB, Fed, CNB)",
    kind="official",
    is_demo=False,
    freshness="delayed",
    url="https://www.ecb.europa.eu/press/html/index.en.html",
    license_note="Headlines and links from the official RSS feeds of the ECB, the Federal Reserve Board and the "
                 "Czech National Bank. Follow the link for the full release.",
)

FEEDS = [
    {"url": "https://www.ecb.europa.eu/rss/press.html", "label": "European Central Bank",
     "instruments": ["EURUSD", "DE10Y", "SX5E"], "indicators": ["ECB_DFR", "EA_HICP"]},
    {"url": "https://www.federalreserve.gov/feeds/press_monetary.xml", "label": "Federal Reserve Board",
     "instruments": ["US2Y", "US10Y", "SPX"], "indicators": ["FED_FUNDS", "US_CPI"]},
    {"url": "https://www.cnb.cz/en/.content/rss-feed/rss-feed_tz.xml", "label": "Czech National Bank",
     "instruments": ["EURCZK", "CZ10Y", "PX"], "indicators": ["CNB_REPO", "CZ_CPI"]},
]
PER_FEED = 25
TAG = re.compile(r"<[^>]+>")


def _text(node: ET.Element | None) -> str:
    if node is None or node.text is None:
        return ""
    return " ".join(html.unescape(TAG.sub(" ", node.text)).split())


def parse_feed(xml_text: str, feed: dict) -> list[NewsRecord]:
    try:
        root = ET.fromstring(xml_text.lstrip("﻿").encode())
    except ET.ParseError as exc:
        raise ProviderError(f"{feed['label']} feed is not valid XML ({exc})") from exc
    out = []
    for item in root.iter("item"):
        title, link = _text(item.find("title")), _text(item.find("link"))
        when = _text(item.find("pubDate"))
        if not title or not link or not when:
            continue
        try:
            published = parsedate_to_datetime(when).astimezone(UTC).replace(tzinfo=None)
        except (TypeError, ValueError):
            continue
        summary = _text(item.find("description"))
        if summary == title:
            summary = ""
        out.append(NewsRecord(
            id="cb-" + hashlib.sha1(link.encode()).hexdigest()[:16],
            headline=title[:200],
            summary=(summary[:297] + "…") if len(summary) > 300 else summary,
            published_at=published,
            category="rates",
            source_label=feed["label"],
            url=link.replace("europa.eu//", "europa.eu/"),
            related_instruments=list(feed["instruments"]),
            related_indicators=list(feed["indicators"]),
        ))
        if len(out) >= PER_FEED:
            break
    return out


class PressReleaseProvider(HttpProvider):
    source = PRESS_SOURCE

    def __init__(self, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)

    def fetch(self) -> ProviderBundle:
        news: list[NewsRecord] = []
        errors = []
        for feed in FEEDS:
            try:
                news += parse_feed(self.get(feed["url"]).text, feed)
            except ProviderError as exc:  # one feed down should not hide the other two
                errors.append(str(exc))
        if not news:
            raise ProviderError("; ".join(errors) or "no press releases in any feed")
        seen, unique = set(), []
        for n in news:
            if n.id not in seen:
                seen.add(n.id)
                unique.append(n)
        return ProviderBundle(news=unique)

