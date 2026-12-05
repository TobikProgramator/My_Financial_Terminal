"""Live intelligence feed: providers, normalisation, persistence, classification, clustering, ranking, API.

Provider responses are mocked (Finnhub's documented JSON shape; RSS/Atom as published); no live calls.
"""

import json
import logging
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.config import Settings, get_settings
from app.ingestion.pipeline import purge_finnhub, run_provider
from app.main import app
from app.providers.base import NewsRecord, Provider, ProviderBundle, ProviderError, SourceInfo
from app.providers.finnhub import FinnhubNewsProvider, normalize
from app.providers.newsutil import canonical_url, date_from_title
from app.providers.press import CZSO, FeedNewsProvider, parse_feed
from app.services import auth, news_feed
from app.services.news_classify import RuleClassifier
from app.services.news_cluster import independent_publishers, recluster
from app.services.news_rank import WEIGHTS, UserContext, recency, score
from tests.test_real_only import fresh_session

KEY = "fh-SECRET-key-555"
# Relative to the real clock: ingestion prunes news older than the retention window measured from now.
NOW = datetime.now(UTC).replace(tzinfo=None, minute=0, second=0, microsecond=0)


def fh_item(i: int, **kw) -> dict:
    base = {
        "id": 7000 + i,
        "category": "general",
        "datetime": int(datetime(2026, 10, 25, 10, i).timestamp()) + 7200,
        "headline": f"Story number {i} about markets",
        "summary": "A short provider summary.",
        "source": "Reuters",
        "url": f"https://www.reuters.com/markets/story-{i}?utm_source=x",
        "related": "",
        "image": "",
    }
    return {**base, **kw}


class Mock:
    def __init__(self, handler):
        self.handler, self.requests = handler, []

    def client(self):
        def h(req):
            self.requests.append(req)
            return self.handler(req)

        return httpx.Client(transport=httpx.MockTransport(h))


def finnhub(handler, **kw) -> tuple[FinnhubNewsProvider, Mock]:
    mock = Mock(handler)
    p = FinnhubNewsProvider(KEY, client=mock.client(), today=date(2026, 10, 25), **kw)
    p.limiter.min_interval = 0
    return p, mock


# ---------------------------------------------------------------- providers and normalisation


def test_finnhub_uses_the_header_and_normalises_items():
    p, mock = finnhub(
        lambda req: httpx.Response(
            200, json=[fh_item(1, related="NVDA,AMD"), fh_item(2, url="not a url"), fh_item(3, headline="")]
        )
    )
    b = p.fetch()
    req = mock.requests[0]
    assert req.headers["X-Finnhub-Token"] == KEY and KEY not in str(req.url) and "token" not in req.url.params
    assert [r.url.params["category"] for r in mock.requests] == ["general", "forex", "crypto", "merger"]
    recs = {r.headline: r for r in b.news}
    assert list(recs) == ["Story number 1 about markets"]  # invalid link and empty headline skipped
    r = recs["Story number 1 about markets"]
    assert r.companies == ["NVDA", "AMD"] and r.source_label == "Reuters" and r.published_precision == "datetime"
    assert r.canonical_url == "https://reuters.com/markets/story-1" and r.url.endswith("utm_source=x")
    assert r.published_at == datetime.fromtimestamp(fh_item(1)["datetime"], UTC).replace(
        tzinfo=None
    )  # UTC, from the unix timestamp
    assert any("skipped" in n for n in b.notes) and b.news_mode == "merge" and b.news_retention_days == 14


def test_finnhub_missing_time_is_unknown_not_now():
    r = normalize(fh_item(1, datetime=0), "general")
    assert r.published_at is None and r.published_precision == "unknown"


def test_finnhub_incremental_min_id_and_company_news():
    p, mock = finnhub(lambda req: httpx.Response(200, json=[]), last_ids={"general": 9001}, symbols=["NVDA"])
    p.fetch()
    gen = next(r for r in mock.requests if r.url.params.get("category") == "general")
    assert gen.url.params["minId"] == "9001"
    comp = next(r for r in mock.requests if r.url.path.endswith("/company-news"))
    assert comp.url.params["symbol"] == "NVDA" and comp.url.params["from"] == "2026-10-22"


@pytest.mark.parametrize("status, text", [(401, "key was rejected"), (429, "rate limit")])
def test_finnhub_auth_and_rate_limit_failures_stop_without_leaking_the_key(status, text, caplog):
    p, mock = finnhub(lambda req: httpx.Response(status, json={"error": "nope"}))
    with caplog.at_level(logging.DEBUG), pytest.raises(ProviderError) as exc:
        p.fetch()
    assert text in str(exc.value) and KEY not in str(exc.value) and KEY not in caplog.text
    assert len(mock.requests) == 1  # no further calls once the key or the quota is refused


def test_finnhub_one_category_failing_is_partial():
    def h(req):
        return (
            httpx.Response(500)
            if req.url.params.get("category") == "crypto"
            else httpx.Response(200, json=[fh_item(4)])
        )

    b = finnhub(h)[0].fetch()
    assert b.news and any("HTTP 500" in n for n in b.notes)


def test_rss_dates_precision_and_canonical_urls():
    rss = """<rss><channel>
      <item><title>23. 10. 2026 Harvest Estimates - September 2026</title><link>https://csu.gov.cz/rychle-informace/x</link>
            <description>Lower production</description></item>
      <item><title>Undated item</title><link>https://csu.gov.cz/y</link></item></channel></rss>"""
    items = parse_feed(rss, CZSO.feeds[0])
    a, b = items
    assert a.headline == "Harvest Estimates - September 2026" and a.published_at == datetime(2026, 10, 23)
    assert a.published_precision == "date"  # the day is known, the time is not
    assert b.published_at is None and b.published_precision == "unknown"
    atom = """<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom news</title>
      <link href="https://example.test/a/"/><updated>2026-10-24T08:00:00+02:00</updated></entry></feed>"""
    (c,) = parse_feed(atom, {"url": "https://example.test/feed", "label": "Example"})
    assert c.published_at == datetime(2026, 10, 24, 6, 0) and c.canonical_url == "https://example.test/a"
    assert canonical_url("http://WWW.Example.com//a/b/?utm_campaign=z&id=3#frag") == "https://example.com/a/b?id=3"
    assert date_from_title("No date here") == (None, "No date here")


def test_one_official_feed_down_still_delivers_the_others():
    from app.providers.press import EU_REGULATORS

    ok = """<rss><channel><item><title>ESMA streamlines Q&amp;As</title><link>https://www.esma.europa.eu/n/1</link>
      <pubDate>Fri, 23 Oct 2026 10:00:00 GMT</pubDate></item></channel></rss>"""
    mock = Mock(lambda req: httpx.Response(200, text=ok) if "esma" in str(req.url) else httpx.Response(503))
    p = FeedNewsProvider(EU_REGULATORS, client=mock.client())
    p.limiter.min_interval = 0
    b = p.fetch()
    assert [n.headline for n in b.news] == ["ESMA streamlines Q&As"]
    assert b.notes and b.notes[0].startswith("European Commission unavailable")


# ---------------------------------------------------------------- persistence


class StaticNews(Provider):
    def __init__(self, source: SourceInfo, news: list[NewsRecord], retention: int | None = 30):
        self.source, self.news, self.retention = source, news, retention

    def fetch(self):
        return ProviderBundle(news=list(self.news), news_mode="merge", news_retention_days=self.retention)


SRC = SourceInfo(id="finnhub", name="Finnhub", kind="vendor", is_demo=False, freshness="delayed")


def rec(i: int, when: datetime | None, headline: str | None = None, publisher: str = "Reuters", **kw) -> NewsRecord:
    url = kw.pop("url", f"https://news.test/{i}")
    return NewsRecord(
        id=f"t-{i}",
        headline=headline or f"Headline {i}",
        summary=kw.pop("summary", f"Summary {i}"),
        published_at=when,
        category="general",
        source_label=publisher,
        url=url,
        canonical_url=canonical_url(url),
        provider="finnhub",
        published_precision="datetime" if when else "unknown",
        **kw,
    )


def test_refetch_updates_in_place_and_retention_spares_saved(tmp_path):
    s = fresh_session(tmp_path)
    old, new = (
        datetime.now(UTC).replace(tzinfo=None) - timedelta(days=40),
        datetime.now(UTC).replace(tzinfo=None) - timedelta(hours=1),
    )
    run_provider(s, StaticNews(SRC, [rec(1, new), rec(2, old), rec(3, old)], retention=None))
    first_seen = s.get(m.NewsItem, "t-1").first_seen_at
    s.add(m.ArticleState(user_id=None, article_id="t-3", saved=True, hidden=False, note=""))
    s.commit()
    run_provider(s, StaticNews(SRC, [rec(1, new, headline="Headline 1 (updated)")]))  # 30-day retention
    from sqlalchemy import select

    rows = {n.id: n for n in s.scalars(select(m.NewsItem))}
    assert set(rows) == {"t-1", "t-3"}  # t-2 expired; t-3 kept because it is saved
    assert rows["t-1"].headline == "Headline 1 (updated)" and rows["t-1"].first_seen_at == first_seen
    assert s.query(m.NewsItem).filter_by(id="t-1").count() == 1  # no duplicate rows on refresh


def test_same_url_under_another_id_is_stored_once(tmp_path):
    s = fresh_session(tmp_path)
    run_provider(
        s,
        StaticNews(
            SRC,
            [
                rec(1, NOW, url="https://news.test/same?utm_source=a"),
                rec(2, NOW, url="https://news.test/same?utm_source=b"),
            ],
        ),
    )
    assert s.query(m.NewsItem).count() == 1


def test_finnhub_data_is_purged_without_a_key(tmp_path):
    s = fresh_session(tmp_path)
    run_provider(s, StaticNews(SRC, [rec(1, NOW)]))
    assert purge_finnhub(s) == 1 and s.query(m.NewsItem).count() == 0


# ---------------------------------------------------------------- classification


def test_rule_classifier_topics_regions_and_entities():
    clf = RuleClassifier({"NVDA": ["Nvidia"], "EURCZK": ["koruna"]}, {"NVDA": "NVDA"})
    c = clf.classify(
        "Fed cuts interest rates by 25 basis points",
        "",
        hints=[],
        regions=[],
        companies=[],
        publisher="Reuters",
        tier=None,
    )
    assert "central_banks" in c.topics and "US" in c.regions and "FED_FUNDS" in c.indicators and c.tier == "established"
    c = clf.classify(
        "Czech inflation slows to 2.1% in September",
        "The koruna firmed.",
        hints=[],
        regions=["CZ"],
        companies=[],
        publisher="Czech Statistical Office",
        tier="primary",
    )
    assert {"inflation_data", "czechia_ce"} <= set(c.topics) and "CZ_CPI" in c.indicators and "EURCZK" in c.instruments
    c = clf.classify(
        "Nvidia unveils new AI chips for data centers",
        "",
        hints=[],
        regions=[],
        companies=["NVDA"],
        publisher="Yahoo",
        tier=None,
    )
    assert "ai_tech" in c.topics and c.instruments == ["NVDA"] and c.tier == "aggregator"
    c = clf.classify("Quiet day", "", hints=["markets"], regions=[], companies=[], publisher="Unknown", tier=None)
    assert c.topics == [] and c.tier == "unrated"  # a catch-all provider category is not a topic


# ---------------------------------------------------------------- clustering


def _rows(s, specs):
    run_provider(s, StaticNews(SRC, [rec(i, w, h, p, **kw) for i, (w, h, p, kw) in enumerate(specs)]))
    recluster(s, now=NOW + timedelta(hours=1))
    s.commit()
    from sqlalchemy import select

    return {n.id: n for n in s.scalars(select(m.NewsItem))}


def test_syndicated_copies_are_not_independent_and_different_stories_stay_apart(tmp_path):
    s = fresh_session(tmp_path)
    rows = _rows(
        s,
        [
            (
                NOW - timedelta(hours=3),
                "Nvidia beats quarterly revenue estimates on AI demand",
                "Reuters",
                {"companies": ["NVDA"]},
            ),
            (
                NOW - timedelta(hours=2),
                "Nvidia beats quarterly revenue estimates on AI demand",
                "Yahoo",
                {"companies": ["NVDA"]},
            ),
            (
                NOW - timedelta(hours=1),
                "Nvidia tops quarterly revenue estimates as AI demand stays strong",
                "Bloomberg",
                {"companies": ["NVDA"]},
            ),
            (NOW - timedelta(hours=1), "Nvidia faces antitrust probe in France", "Reuters", {"companies": ["NVDA"]}),
        ],
    )
    a, copy, indep, other = rows["t-0"], rows["t-1"], rows["t-2"], rows["t-3"]
    assert copy.cluster_id == a.cluster_id == indep.cluster_id == "t-0"
    assert a.story_role == "primary" and copy.story_role == "copy" and indep.story_role == "follow_up"
    assert other.cluster_id == "t-3"  # same company, different development: not merged
    members = [a, copy, indep]
    assert independent_publishers(members) == ["Reuters", "Bloomberg"]


# ---------------------------------------------------------------- ranking


def test_relevance_time_decay_unknown_time_and_user_boost():
    assert abs(sum(WEIGHTS.values()) - 1) < 1e-9
    assert recency(NOW, None, NOW) == 1.0 and abs(recency(NOW - timedelta(hours=18), None, NOW) - 0.5) < 1e-3
    assert recency(None, NOW, NOW) == 0.25  # an undated item never ranks as fresh
    common = dict(
        headline="Fed holds rates",
        topics=["central_banks"],
        regions=["US"],
        instruments=["US10Y"],
        indicators=["FED_FUNDS"],
        tier="primary",
        first_seen=None,
        role="primary",
        independent=1,
        now=NOW,
    )
    fresh = score(published_at=NOW, user=UserContext(), **common)
    stale = score(published_at=NOW - timedelta(days=3), user=UserContext(), **common)
    mine = score(published_at=NOW - timedelta(days=3), user=UserContext(watched={"US10Y"}), **common)
    assert fresh["score"] > stale["score"] and mine["score"] > stale["score"]
    assert set(fresh["parts"]) == set(WEIGHTS) and all(0 <= v <= 1 for v in fresh["parts"].values())


# ---------------------------------------------------------------- feed, detail, briefing, states


@pytest.fixture()
def seeded(client, session):
    from sqlalchemy import delete

    session.execute(delete(m.ArticleState))
    session.execute(delete(m.NewsItem).where(m.NewsItem.source_id == "finnhub"))
    session.commit()
    now = datetime.now(UTC).replace(tzinfo=None)
    run_provider(
        session,
        StaticNews(
            SRC,
            [
                rec(1, now - timedelta(hours=1), "Fed cuts interest rates by 25 basis points", "Reuters"),
                rec(2, now - timedelta(hours=2), "Czech inflation slows in September", "Czech Statistical Office"),
                rec(
                    3,
                    now - timedelta(hours=5),
                    "Nvidia unveils new AI chips",
                    "Bloomberg",
                    companies=["NVDA"],
                    summary="",
                ),
                rec(4, None, "An undated note on markets", "Unknown Blog"),
                rec(5, now - timedelta(days=5), "Old oil supply story from OPEC", "Reuters"),
            ],
            retention=None,
        ),
    )
    recluster(session)
    session.commit()
    yield
    session.execute(delete(m.ArticleState))
    session.execute(delete(m.NewsItem).where(m.NewsItem.source_id == "finnhub"))
    session.commit()


def _client(**settings) -> TestClient:
    app.dependency_overrides[get_settings] = lambda: Settings(**{"finnhub_api_key": "", **settings})
    return TestClient(app)


@pytest.fixture(autouse=False)
def api(seeded):
    c = _client()
    yield c
    app.dependency_overrides.pop(get_settings, None)


def test_feed_filters_search_sort_and_attribution(api):
    body = api.get("/api/intelligence/feed", params={"sources": "finnhub"}).json()
    ids = [i["id"] for i in body["items"]]
    assert set(ids) == {"t-1", "t-2", "t-3", "t-4", "t-5"}
    first = body["items"][0]
    assert first["publisher"] and first["url"].startswith("https://") and "score_parts" in first
    undated = next(i for i in body["items"] if i["id"] == "t-4")
    assert undated["published_at"] is None and undated["published_precision"] == "unknown"
    assert ids.index("t-4") > ids.index("t-1")  # undated never outranks fresh news
    t = api.get("/api/intelligence/feed", params={"sources": "finnhub", "topics": "central_banks"}).json()
    assert [i["id"] for i in t["items"]] == ["t-1"]
    q = api.get("/api/intelligence/feed", params={"sources": "finnhub", "q": "nvidia"}).json()
    assert [i["id"] for i in q["items"]] == ["t-3"]
    by_time = api.get("/api/intelligence/feed", params={"sources": "finnhub", "sort": "time"}).json()["items"]
    assert [i["id"] for i in by_time][:2] == ["t-1", "t-2"] and by_time[-1]["id"] == "t-4"
    assert {s["id"] for s in body["sources"]} >= {"finnhub"}
    fh = next(s for s in body["sources"] if s["id"] == "finnhub")
    assert fh["state"] == "not_configured"  # no key in this test configuration


def test_article_detail_separates_reported_facts_from_analysis(api):
    d = api.get("/api/intelligence/articles/t-3").json()
    intel = d["intelligence"]
    assert intel["what_happened"] == {
        "text": "Nvidia unveils new AI chips",
        "attributed_to": "Bloomberg",
        "basis": "headline",
    }
    assert "full article was not read" in intel["method"] and any("No excerpt" in u for u in intel["uncertainty"])
    assert intel["why_it_matters"] and all(w["topic"] in d["topics"] for w in intel["why_it_matters"])
    assert intel["verification"]["original"]["url"] == "https://news.test/3"
    assert api.get("/api/intelligence/articles/nope").status_code == 404


def test_briefing_has_no_undated_old_or_filler_stories(api):
    b = api.get("/api/intelligence/briefing").json()
    ids = [i["id"] for i in b["items"]]
    assert "t-4" not in ids and "t-5" not in ids and len(ids) <= 5
    assert b["generated_at"] and b["window"]["from"] and all(i["sources"][0]["url"] for i in b["items"])


def test_states_preferences_views_and_ownership(api):
    assert api.post("/api/intelligence/articles/t-1/state", json={"saved": True, "read": True}).json()["saved"]
    assert api.post("/api/intelligence/articles/t-2/state", json={"hidden": True}).json()["hidden"]
    feed = api.get("/api/intelligence/feed", params={"sources": "finnhub"}).json()["items"]
    assert "t-2" not in [i["id"] for i in feed]
    assert [i["id"] for i in api.get("/api/intelligence/feed", params={"saved_only": True}).json()["items"]] == ["t-1"]
    assert api.put("/api/intelligence/preferences", json={"followed_topics": ["ai_tech", "bogus"]}).json()[
        "followed_topics"
    ] == ["ai_tech"]
    v = api.post("/api/intelligence/views", json={"name": "AI", "filters": {"topics": "ai_tech", "evil": 1}}).json()
    assert v["filters"] == {"topics": "ai_tech"}

    tok = api.post("/api/auth/dev-login", json={"email": "news-reader@example.cz", "name": "Reader"}).json()[
        "session_token"
    ]
    other = TestClient(app, cookies={auth.SESSION_COOKIE_NAME: tok})
    mine = other.get("/api/intelligence/feed", params={"sources": "finnhub"}).json()["items"]
    t1 = next(i for i in mine if i["id"] == "t-1")
    assert t1["state"]["saved"] is False and "t-2" in [i["id"] for i in mine]  # guest's marks are not theirs
    assert other.get("/api/intelligence/views").json()["items"] == []
    assert other.delete(f"/api/intelligence/views/{v['id']}").status_code == 404
    assert other.get("/api/intelligence/preferences").json()["followed_topics"] == []


def test_freshness_states(session):
    settings = Settings(finnhub_api_key="x", news_refresh_minutes=15)
    src = session.get(m.DataSource, "finnhub") or m.DataSource(
        id="finnhub", name="Finnhub", kind="vendor", is_demo=False, freshness="delayed"
    )
    session.add(src)
    for age, err, expect in [(5, None, "current"), (120, None, "delayed"), (120, "HTTP 500", "cached")]:
        src.last_success_at, src.last_error = datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=age), err
        session.commit()
        st = next(x for x in news_feed.news_sources(session, settings) if x["id"] == "finnhub")
        assert st["state"] == expect
    src.last_success_at, src.last_error = None, "HTTP 401"
    session.commit()
    assert next(x for x in news_feed.news_sources(session, settings) if x["id"] == "finnhub")["state"] == "unavailable"


def test_manual_refresh_has_a_cooldown(api, monkeypatch):
    import app.api.news as news_api

    monkeypatch.setattr(news_api, "refresh_news", lambda *a, **k: [])
    monkeypatch.setattr(news_api, "_last_refresh", None)
    assert api.post("/api/intelligence/refresh").json()["started"] is True
    again = api.post("/api/intelligence/refresh").json()
    assert again["started"] is False and "next in" in again["reason"]
    assert json.dumps(again).count(KEY) == 0
