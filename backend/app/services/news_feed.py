"""The intelligence feed: filtered, story-grouped, ranked news with per-user state, detail and a daily briefing.

Reads only stored articles (providers are polled by the background loop), so opening or refreshing the page never
calls a news provider. Everything the platform adds is labelled as such: classification and analysis are
rule-based on the headline and the provider's excerpt (the full article is never read), and observed price
changes are shown as observations over a stated period, never as the cause.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.services import analytics as an
from app.services.intelligence import resolve_fact
from app.services.market import sources
from app.services.news_classify import REGIONS, TOPICS
from app.services.news_cluster import independent_publishers
from app.services.news_rank import UserContext, importance, is_breaking, score
from app.services.series import cache

MAX_WINDOW_DAYS = 90
SCAN_LIMIT = 3000
NEWS_SOURCES = ("cb_press", "czso_news", "eu_reg_news", "sec_news", "finnhub")
BRIEFING_HOURS = 36
BRIEFING_MIN_SCORE = 35.0
BRIEFING_MIN_IMPORTANCE = 0.6  # decisions, data, earnings, policy; not interviews or unclassified items
ANALYSIS_METHOD = "Rule-based, from the headline and the provider's excerpt only (the full article was not read)."

WHY = {
    "central_banks": "Central-bank decisions and communication set short-term interest rates and shape expectations "
    "for bond yields, the currency and borrowing costs.",
    "inflation_data": "Official economic data feed into the inflation and growth outlook that central banks and bond "
    "markets react to.",
    "equities_earnings": "Company results, guidance and deals inform valuations of the company and, at scale, of "
    "its sector and index.",
    "ai_tech": "Spending and competition in AI and semiconductors concentrate in a few large companies that weigh "
    "heavily in US equity indices.",
    "geopolitics_trade": "Trade measures and conflicts can change costs, supply chains and risk appetite across "
    "markets.",
    "commodities_energy": "Commodity supply and demand pass through to energy costs, inflation and producers' "
    "earnings.",
    "fx": "Exchange-rate moves change the value of foreign revenues and imported inflation.",
    "crypto": "Crypto-asset prices are volatile and react to regulation and flows into listed products.",
    "czechia_ce": "Czech and Central European developments matter for the koruna, CNB policy and local assets.",
    "real_estate": "Housing markets depend on mortgage rates, incomes and supply; they move slowly and are revised.",
    "regulation": "Regulatory and supervisory actions change the rules, costs and risks firms operate under.",
    "global_markets": "Broad market moves change the backdrop for every asset class.",
}


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _iso(d: datetime | date | None) -> str | None:
    if d is None:
        return None
    return d.isoformat() + ("Z" if isinstance(d, datetime) else "")


def _owner(model, user: m.User | None):
    return model.user_id == user.id if user else model.user_id.is_(None)


# ---------------------------------------------------------------- user context and preferences


def preferences(session: Session, user: m.User | None) -> m.NewsPreferences:
    row = session.scalar(select(m.NewsPreferences).where(_owner(m.NewsPreferences, user)))
    if row is None:
        row = m.NewsPreferences(
            user_id=user.id if user else None,
            followed_topics=[],
            followed_regions=[],
            default_sort="relevance",
            context_level="standard",
            prioritise_watchlist=True,
        )
        session.add(row)
        session.flush()
    return row


def prefs_out(p: m.NewsPreferences) -> dict:
    return {
        "followed_topics": p.followed_topics or [],
        "followed_regions": p.followed_regions or [],
        "default_sort": p.default_sort,
        "context_level": p.context_level,
        "prioritise_watchlist": p.prioritise_watchlist,
    }


def update_preferences(session: Session, user: m.User | None, patch: dict) -> dict:
    p = preferences(session, user)
    if "followed_topics" in patch:
        p.followed_topics = [t for t in patch["followed_topics"] if t in TOPICS]
    if "followed_regions" in patch:
        p.followed_regions = [r for r in patch["followed_regions"] if r in REGIONS]
    if patch.get("default_sort") in ("relevance", "time"):
        p.default_sort = patch["default_sort"]
    if patch.get("context_level") in ("compact", "standard", "full"):
        p.context_level = patch["context_level"]
    if isinstance(patch.get("prioritise_watchlist"), bool):
        p.prioritise_watchlist = patch["prioritise_watchlist"]
    session.commit()
    return prefs_out(p)


def user_context(session: Session, user: m.User | None, now: datetime) -> UserContext:
    p = preferences(session, user)
    wl = select(m.Watchlist.id).where(_owner(m.Watchlist, user))
    watched = set(session.scalars(select(m.WatchlistItem.instrument_id).where(m.WatchlistItem.watchlist_id.in_(wl))))
    upcoming = set(
        session.scalars(
            select(m.EconomicEvent.indicator_id).where(
                m.EconomicEvent.scheduled_at >= now - timedelta(days=2),
                m.EconomicEvent.scheduled_at <= now + timedelta(days=2),
                m.EconomicEvent.indicator_id.is_not(None),
            )
        )
    )
    return UserContext(
        watched=watched,
        topics=set(p.followed_topics or []),
        regions=set(p.followed_regions or []),
        prioritise_watchlist=p.prioritise_watchlist,
        upcoming_indicators=upcoming,
    )


def _states(session: Session, user: m.User | None, ids: list[str] | None = None) -> dict[str, m.ArticleState]:
    q = select(m.ArticleState).where(_owner(m.ArticleState, user))
    if ids is not None:
        q = q.where(m.ArticleState.article_id.in_(ids))
    return {s.article_id: s for s in session.scalars(q)}


def set_state(session: Session, user: m.User | None, article_id: str, patch: dict) -> dict | None:
    if session.get(m.NewsItem, article_id) is None:
        return None
    st = session.scalar(
        select(m.ArticleState).where(_owner(m.ArticleState, user), m.ArticleState.article_id == article_id)
    )
    if st is None:
        st = m.ArticleState(
            user_id=user.id if user else None, article_id=article_id, saved=False, hidden=False, note=""
        )
        session.add(st)
    if isinstance(patch.get("saved"), bool):
        st.saved = patch["saved"]
    if isinstance(patch.get("hidden"), bool):
        st.hidden = patch["hidden"]
    if isinstance(patch.get("read"), bool):
        st.read_at = _now() if patch["read"] else None
    if isinstance(patch.get("note"), str):
        st.note = patch["note"][:4000]
    st.updated_at = _now()
    session.commit()
    return _state_out(st)


def _state_out(st: m.ArticleState | None) -> dict:
    return {
        "saved": bool(st and st.saved),
        "read": bool(st and st.read_at),
        "hidden": bool(st and st.hidden),
        "note": st.note if st else "",
    }


# ---------------------------------------------------------------- freshness of the news sources


def news_sources(session: Session, settings: Settings) -> list[dict]:
    srcs = sources(session)
    now = _now()
    interval = settings.news_refresh_minutes or 15
    out = []
    for sid in NEWS_SOURCES:
        s = srcs.get(sid)
        if sid == "finnhub" and not settings.finnhub_api_key:
            out.append(
                {
                    "id": sid,
                    "name": "Finnhub - market and company news",
                    "state": "not_configured",
                    "last_success_at": None,
                    "last_error": None,
                    "kind": "vendor",
                }
            )
            continue
        if s is None:
            if sid != "finnhub" and settings.enable_press:
                out.append(
                    {
                        "id": sid,
                        "name": sid,
                        "state": "pending",
                        "last_success_at": None,
                        "last_error": None,
                        "kind": "official",
                    }
                )
            continue
        age_min = (now - s.last_success_at).total_seconds() / 60 if s.last_success_at else None
        if s.last_error and (age_min is None or age_min > 2 * interval):
            state = "unavailable" if age_min is None else "cached"  # failing; older items still shown
        elif age_min is None:
            state = "pending"
        elif age_min > 3 * interval:
            state = "delayed"
        else:
            state = "current"
        out.append(
            {
                "id": sid,
                "name": s.name,
                "state": state,
                "last_success_at": _iso(s.last_success_at),
                "last_error": s.last_error,
                "kind": s.kind,
            }
        )
    if any(
        n.source_id == "demo"
        for n in session.scalars(select(m.NewsItem).where(m.NewsItem.source_id == "demo").limit(1))
    ):
        out.append(
            {
                "id": "demo",
                "name": "Simulated demonstration items",
                "state": "simulated",
                "last_success_at": None,
                "last_error": None,
                "kind": "demo",
            }
        )
    return out


# ---------------------------------------------------------------- feed


def _names(session: Session) -> tuple[dict[str, str], dict[str, str]]:
    insts = {i.id: i.name for i in session.scalars(select(m.Instrument))}
    inds = {i.id: i.name for i in session.scalars(select(m.Indicator))}
    return insts, inds


def _when(n: m.NewsItem) -> datetime | None:
    return n.published_at or n.first_seen_at


def _article(n: m.NewsItem, insts: dict, inds: dict) -> dict:
    return {
        "id": n.id,
        "headline": n.headline,
        "summary": n.summary or None,
        "publisher": n.source_label,
        "author": n.author,
        "url": n.url,
        "published_at": _iso(n.published_at),
        "published_precision": n.published_precision or ("datetime" if n.published_at else "unknown"),
        "updated_at": _iso(n.updated_at),
        "retrieved_at": _iso(n.retrieved_at),
        "first_seen_at": _iso(n.first_seen_at),
        "language": n.language,
        "topics": n.topics or [],
        "regions": n.regions or [],
        "instruments": [{"id": i, "name": insts.get(i, i)} for i in (n.related_instruments or []) if i in insts],
        "indicators": [{"id": i, "name": inds.get(i, i)} for i in (n.related_indicators or []) if i in inds],
        "companies": n.companies or [],
        "provider": n.provider or n.source_id,
        "source_id": n.source_id,
        "source_tier": n.source_tier or "unrated",
        "image_url": n.image_url,
        "role": n.story_role or "primary",
        "is_demo": n.source_id == "demo",
    }


def _groups(rows: list[m.NewsItem]) -> dict[str, list[m.NewsItem]]:
    out: dict[str, list[m.NewsItem]] = {}
    for n in rows:
        out.setdefault(n.cluster_id or n.id, []).append(n)
    for members in out.values():
        members.sort(key=lambda n: (_when(n) or datetime.max, n.id))
    return out


def feed(
    session: Session,
    settings: Settings,
    user: m.User | None,
    *,
    q: str | None = None,
    topics: list[str] | None = None,
    regions: list[str] | None = None,
    publishers: list[str] | None = None,
    sources_: list[str] | None = None,
    days: int = 7,
    date_from: date | None = None,
    date_to: date | None = None,
    sort: str | None = None,
    saved_only: bool = False,
    unread_only: bool = False,
    show_hidden: bool = False,
    instrument: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict:
    now = _now()
    if settings.demo_data:  # the simulated dataset has fixed dates: anchor there and cover all of it
        newest = session.scalar(select(func.max(m.NewsItem.published_at)))
        now = max(newest, now - timedelta(days=MAX_WINDOW_DAYS)) + timedelta(hours=1) if newest else now
        days = MAX_WINDOW_DAYS
    prefs = preferences(session, user)
    sort = sort if sort in ("relevance", "time") else prefs.default_sort
    start = (
        datetime.combine(date_from, datetime.min.time())
        if date_from
        else now - timedelta(days=min(days, MAX_WINDOW_DAYS))
    )
    end = datetime.combine(date_to, datetime.max.time()) if date_to else now + timedelta(days=1)
    when = m.NewsItem.published_at
    rows = list(
        session.scalars(
            select(m.NewsItem)
            .where(or_((when >= start) & (when <= end), when.is_(None) & (m.NewsItem.first_seen_at >= start)))
            .order_by(m.NewsItem.published_at.desc())
            .limit(SCAN_LIMIT)
        )
    )
    insts, inds = _names(session)
    ctx = user_context(session, user, now)
    states = _states(session, user)
    groups = _groups(rows)
    needle = (q or "").strip().lower()

    def matches(n: m.NewsItem, facet: str | None = None) -> bool:
        if facet != "topic" and topics and not set(topics) & set(n.topics or []):
            return False
        if facet != "region" and regions and not set(regions) & set(n.regions or []):
            return False
        if facet != "publisher" and publishers and n.source_label not in publishers:
            return False
        if sources_ and n.source_id not in sources_:
            return False
        if instrument and instrument not in (n.related_instruments or []):
            return False
        if needle and needle not in f"{n.headline} {n.summary} {n.source_label}".lower():
            return False
        return True

    stories, facets = [], {"topics": {}, "regions": {}, "publishers": {}}
    for members in groups.values():
        for facet, key, values in (
            ("topic", "topics", lambda n: n.topics or []),
            ("region", "regions", lambda n: n.regions or []),
            ("publisher", "publishers", lambda n: [n.source_label]),
        ):
            hit = next((n for n in members if matches(n, facet)), None)
            if hit is not None:
                for v in values(hit):
                    facets[key][v] = facets[key].get(v, 0) + 1
        passing = [n for n in members if matches(n)]
        if not passing:
            continue
        rep = next((n for n in passing if n.story_role == "primary"), passing[0])
        st = states.get(rep.id)
        if st and st.hidden and not show_hidden:
            continue
        if saved_only and not any(states.get(n.id) and states[n.id].saved for n in members):
            continue
        if unread_only and st and st.read_at:
            continue
        indep = independent_publishers(members)
        s = score(
            headline=rep.headline,
            topics=rep.topics or [],
            regions=rep.regions or [],
            instruments=rep.related_instruments or [],
            indicators=rep.related_indicators or [],
            tier=rep.source_tier,
            published_at=rep.published_at,
            first_seen=rep.first_seen_at,
            role=rep.story_role,
            independent=len(indep),
            user=ctx,
            now=now,
            editorial_entities=rep.provider != "rss" or bool(rep.companies),
        )
        item = _article(rep, insts, inds)
        item.update(
            {
                "score": s["score"],
                "score_parts": s["parts"],
                "breaking": is_breaking(
                    rep.published_at, importance(rep.topics or [], rep.headline), rep.source_tier, now
                ),
                "state": _state_out(st),
                "story": {
                    "id": rep.cluster_id or rep.id,
                    "size": len(members),
                    "independent_publishers": indep,
                    "coverage": [
                        {
                            "id": n.id,
                            "headline": n.headline,
                            "publisher": n.source_label,
                            "url": n.url,
                            "published_at": _iso(n.published_at),
                            "role": n.story_role or "follow_up",
                        }
                        for n in members
                        if n.id != rep.id
                    ],
                },
            }
        )
        stories.append(item)
    if sort == "time":
        stories.sort(key=lambda x: (x["published_at"] is not None, x["published_at"] or "", x["score"]), reverse=True)
    else:
        stories.sort(key=lambda x: (x["score"], x["published_at"] or ""), reverse=True)
    limit = max(1, min(limit, 200))
    newest_retrieval = max((n.retrieved_at for n in rows if n.retrieved_at), default=None)
    return {
        "items": stories[offset : offset + limit],
        "total": len(stories),
        "offset": offset,
        "limit": limit,
        "sort": sort,
        "window": {"from": _iso(start), "to": _iso(min(end, now))},
        "facets": {k: sorted(v.items(), key=lambda kv: -kv[1]) for k, v in facets.items()},
        "sources": news_sources(session, settings),
        "last_retrieved_at": _iso(newest_retrieval),
        "generated_at": _iso(now),
        "ranking": {
            "weights": score(
                headline="",
                topics=[],
                regions=[],
                instruments=[],
                indicators=[],
                tier=None,
                published_at=None,
                first_seen=None,
                role=None,
                independent=0,
                user=ctx,
                now=now,
            )["weights"]
        },
        "topics": TOPICS,
        "regions": REGIONS,
    }


# ---------------------------------------------------------------- detail


def _observed_moves(session: Session, n: m.NewsItem) -> list[dict]:
    """Close before publication -> latest stored close, per linked instrument. An observation, not a cause."""
    if n.published_at is None:
        return []
    series = cache.get_all(session)
    out = []
    for iid in (n.related_instruments or [])[:6]:
        inst, s = session.get(m.Instrument, iid), series.get(iid)
        if inst is None or s is None or not len(s.dates):
            continue
        before = n.published_at.date() - timedelta(days=1)  # last close strictly before the publication day
        i0 = an.index_at_or_before(s.dates, before)
        i1 = len(s.dates) - 1
        if i0 is None or i1 <= i0:
            out.append(
                {
                    "instrument_id": iid,
                    "name": inst.name,
                    "status": "unavailable",
                    "text": "No stored close after the publication date yet.",
                }
            )
            continue
        v = an.change(s.close, i0, i1, inst.quote_type)
        if v is None:
            continue
        unit = "bp" if inst.quote_type == "yield" else "pct"
        out.append(
            {
                "instrument_id": iid,
                "name": inst.name,
                "status": "ok",
                "unit": unit,
                "value": round(float(v), 5),
                "from": {"date": s.dates[i0].isoformat(), "close": float(s.close[i0])},
                "to": {"date": s.dates[i1].isoformat(), "close": float(s.close[i1])},
                "source_id": s.source_id,
                "quote_type": inst.quote_type,
            }
        )
    return out


def _latest_releases(session: Session, indicator_ids: list[str]) -> list[dict]:
    out = []
    for iid in indicator_ids[:6]:
        ind = session.get(m.Indicator, iid)
        o = session.scalar(
            select(m.IndicatorObservation)
            .where(m.IndicatorObservation.indicator_id == iid)
            .order_by(m.IndicatorObservation.period.desc())
            .limit(1)
        )
        if ind and o:
            out.append(
                {
                    "id": iid,
                    "name": ind.name,
                    "value": o.value,
                    "unit": ind.unit,
                    "period": o.period.isoformat(),
                    "frequency": ind.frequency,
                }
            )
    return out


def _upcoming(session: Session, indicator_ids: list[str], now: datetime) -> list[dict]:
    rows = (
        session.scalars(
            select(m.EconomicEvent)
            .where(m.EconomicEvent.indicator_id.in_(indicator_ids), m.EconomicEvent.scheduled_at >= now)
            .order_by(m.EconomicEvent.scheduled_at)
            .limit(5)
        )
        if indicator_ids
        else []
    )
    return [
        {"id": e.id, "title": e.title, "scheduled_at": _iso(e.scheduled_at), "is_demo": e.source_id == "demo"}
        for e in rows
    ]


def structured(
    n: m.NewsItem, members: list[m.NewsItem], insts: dict, inds: dict, session: Session, now: datetime
) -> dict:
    """What happened / why it matters / assets / what next / verification / uncertainty, kept apart by origin."""
    topics = n.topics or []
    reported = n.summary.strip() if n.summary else ""
    indep = independent_publishers(members)
    copies = [x for x in members if x.story_role == "copy"]
    uncertainty = [
        f"Built from the headline{' and the excerpt' if reported else ''} published by {n.source_label}; "
        "the full article was not read."
    ]
    if n.published_precision == "date":
        uncertainty.append("The source gives the publication day only; the time is not known.")
    elif n.published_precision == "unknown" or n.published_at is None:
        uncertainty.append("The source gives no publication time; this may not be new.")
    if not reported:
        uncertainty.append("No excerpt was provided, so only the headline is known.")
    if len(indep) <= 1:
        uncertainty.append("No independent coverage of this story has been retrieved.")
    if copies:
        uncertainty.append(
            f"{len(copies)} republished cop{'y' if len(copies) == 1 else 'ies'} (not independent sources)."
        )
    uncertainty.append("Topics, regions and linked assets are assigned by keyword rules and may be incomplete.")
    return {
        "method": ANALYSIS_METHOD,
        "what_happened": {
            "text": reported or n.headline,
            "attributed_to": n.source_label,
            "basis": "excerpt" if reported else "headline",
        },
        "why_it_matters": [{"topic": t, "label": TOPICS[t], "text": WHY[t]} for t in topics if t in WHY][:3],
        "assets": {
            "instruments": [{"id": i, "name": insts[i]} for i in (n.related_instruments or []) if i in insts],
            "indicators": [{"id": i, "name": inds[i]} for i in (n.related_indicators or []) if i in inds],
            "companies": n.companies or [],
        },
        "watch_next": {
            "upcoming": _upcoming(session, n.related_indicators or [], now),
            "latest_releases": _latest_releases(session, n.related_indicators or []),
        },
        "verification": {
            "original": {"publisher": n.source_label, "url": n.url, "tier": n.source_tier},
            "independent_publishers": indep,
            "coverage": [
                {
                    "id": x.id,
                    "publisher": x.source_label,
                    "headline": x.headline,
                    "url": x.url,
                    "published_at": _iso(x.published_at),
                    "role": x.story_role,
                }
                for x in members
                if x.id != n.id
            ],
        },
        "uncertainty": uncertainty,
    }


def article(session: Session, settings: Settings, user: m.User | None, article_id: str) -> dict | None:
    n = session.get(m.NewsItem, article_id)
    if n is None:
        return None
    now = _now()
    insts, inds = _names(session)
    members = (
        list(session.scalars(select(m.NewsItem).where(m.NewsItem.cluster_id == n.cluster_id))) if n.cluster_id else [n]
    )
    members.sort(key=lambda x: (_when(x) or datetime.max, x.id))
    st = _states(session, user, [n.id]).get(n.id)
    out = _article(n, insts, inds)
    out.update(
        {
            "state": _state_out(st),
            "intelligence": structured(n, members, insts, inds, session, now),
            "observed_moves": _observed_moves(session, n),
            "legacy": {
                "facts": [resolve_fact(session, f) for f in (n.facts or [])],
                "interpretations": n.interpretations or [],
                "analysis": {"text": n.analysis, "method": n.analysis_method} if n.analysis else None,
            },
        }
    )
    return out


# ---------------------------------------------------------------- briefing

BUCKETS = [
    ("crypto", {"crypto"}),
    ("czech_europe", {"czechia_ce"}),
    ("macro_policy", {"central_banks", "inflation_data"}),
    ("markets_earnings", {"equities_earnings", "global_markets"}),
    ("ai_tech", {"ai_tech"}),
    ("geopolitics", {"geopolitics_trade"}),
    ("other", set(TOPICS)),
]


def _bucket(topics: list[str], regions: list[str]) -> str:
    if "CZ" in regions or "CE" in regions or ("EU" in regions and "central_banks" in topics):
        return "czech_europe"
    return next(name for name, ts in BUCKETS if set(topics) & ts or name == "other")


def briefing(session: Session, settings: Settings, user: m.User | None) -> dict:
    """Up to five stories published in the last BRIEFING_HOURS, ranked, at most two per theme, no filler."""
    now = _now()
    since = now - timedelta(hours=BRIEFING_HOURS)
    data = feed(session, settings, user, days=2, sort="relevance", limit=200)
    picked, per_bucket = [], {}
    for s in data["items"]:
        if s["published_at"] is None or s["published_precision"] == "unknown":
            continue  # an undated item may be old news retrieved again
        if datetime.fromisoformat(s["published_at"].rstrip("Z")) < since or s["score"] < BRIEFING_MIN_SCORE:
            continue
        if importance(s["topics"], s["headline"]) < BRIEFING_MIN_IMPORTANCE:
            continue
        b = _bucket(s["topics"], s["regions"])
        if per_bucket.get(b, 0) >= (1 if b in ("crypto", "other") else 2):
            continue
        per_bucket[b] = per_bucket.get(b, 0) + 1
        picked.append(s)
        if len(picked) == 5:
            break
    insts, inds = _names(session)
    items = []
    for s in picked:
        n = session.get(m.NewsItem, s["id"])
        members = (
            list(session.scalars(select(m.NewsItem).where(m.NewsItem.cluster_id == n.cluster_id)))
            if n.cluster_id
            else [n]
        )
        intel = structured(n, members, insts, inds, session, now)
        items.append(
            {
                "id": s["id"],
                "headline": s["headline"],
                "publisher": s["publisher"],
                "url": s["url"],
                "published_at": s["published_at"],
                "published_precision": s["published_precision"],
                "score": s["score"],
                "theme": _bucket(s["topics"], s["regions"]),
                "topics": s["topics"],
                "what_happened": intel["what_happened"],
                "why_it_matters": intel["why_it_matters"],
                "related": intel["assets"],
                "watch_next": intel["watch_next"],
                "sources": [{"publisher": s["publisher"], "url": s["url"]}]
                + [
                    {"publisher": c["publisher"], "url": c["url"]}
                    for c in s["story"]["coverage"]
                    if c["role"] != "copy" and c["url"]
                ][:4],
            }
        )
    return {
        "generated_at": _iso(now),
        "window": {"from": _iso(since), "to": _iso(now)},
        "items": items,
        "considered": data["total"],
        "method": ANALYSIS_METHOD + " Ranked by the feed's relevance score; at most "
        "two stories per theme; stories below a minimum score are left out rather than used as filler.",
        "sources": data["sources"],
    }


# ---------------------------------------------------------------- saved feeds

ALLOWED_FILTERS = {"q", "topics", "regions", "publishers", "sources", "days", "sort", "saved_only", "unread_only"}


def list_views(session: Session, user: m.User | None) -> list[dict]:
    return [
        {"id": v.id, "name": v.name, "filters": v.filters}
        for v in session.scalars(select(m.SavedFeed).where(_owner(m.SavedFeed, user)).order_by(m.SavedFeed.id))
    ]


def create_view(session: Session, user: m.User | None, name: str, filters: dict) -> dict:
    v = m.SavedFeed(
        user_id=user.id if user else None,
        name=name.strip()[:80],
        filters={k: v for k, v in filters.items() if k in ALLOWED_FILTERS},
    )
    session.add(v)
    session.commit()
    return {"id": v.id, "name": v.name, "filters": v.filters}


def delete_view(session: Session, user: m.User | None, view_id: int) -> bool:
    v = session.get(m.SavedFeed, view_id)
    if v is None or v.user_id != (user.id if user else None):
        return False
    session.delete(v)
    session.commit()
    return True
