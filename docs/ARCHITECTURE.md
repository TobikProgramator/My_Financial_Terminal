# Architecture

```
 external sources          backend (FastAPI)                                       frontend (React)
 ────────────────   ┌───────────────────────────────────────────────────────┐    ┌──────────────────┐
  Catalog/Demo ───► │ providers/ ─► ingestion/ ─► persistence ─► services/ ─►│api │ lib/api.ts       │
  real providers ─► │ (adapters)    validate +     (SQLAlchemy   (analytics, │───►│ TanStack Query   │
  (CNB, ECB, FRED, │               provenance     + Alembic)    compare,    │    │ pages/ features/ │
  PSE, SEC, …)     │                                            facts …)    │    │ components/      │
                    └───────────────────────────────────────────────────────┘    └──────────────────┘
```

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Provider adapters | `backend/app/providers/` | Talk to one source and return **normalized records** (`ProviderBundle`). No DB access. Declare `SourceInfo` (kind, freshness, licence note, `is_demo`). Client-side rate limiting via `RateLimiter`. Raise `ProviderError` when unavailable. |
| Ingestion | `backend/app/ingestion/pipeline.py` | Runs a provider in its own transaction, validates, persists with `source_id`, logs an `IngestionRun`. On failure it rolls back, records `last_error`, and **keeps existing data** (the demo fallback). |
| Validation | `backend/app/ingestion/validation.py` | Rejects duplicates, future dates, non-finite values, non-positive prices, high < low, negative volume and unknown instruments, and counts the reasons. |
| Persistence | `backend/app/models.py`, `alembic/` | Market data tables (instruments, price bars, indicators, observations, events, news, real-estate series) carry provenance. User state (watchlists, saved comparisons, notes) is separate and never touched by ingestion. Portable types work on SQLite and PostgreSQL. |
| Services | `backend/app/services/` | Pure analytics (`analytics.py`), an in-process series cache keyed on the latest ingestion run, and domain services: market directory/detail, comparison, dashboard and anomaly detection, intelligence fact resolution, macro/calendar, real estate. |
| API | `backend/app/api/` | Thin routers. `/api/meta` exposes mode (real/mixed/demo), features, sources and the ingestion log. |
| Frontend | `frontend/src/` | `lib/` (typed API client, hooks, formatting, safe storage), `components/` (UI primitives, charts), `features/tour`, `features/welcome`, `pages/`. |

## Key design decisions

* **Real data only by default.** With `DEMO_DATA=false` (the default) start-up seeds a figure-free reference
  catalogue (`providers/catalog.py`) for the instruments and indicators that enabled sources cover, then runs
  the real providers; leftover simulated rows are purged (`ingestion/pipeline.py::purge_demo`). `/api/meta`
  reports `features` (real estate, calendar events, news) so the UI hides sections with no real data.
* **The demo dataset is a provider like any other, for tests.** With `DEMO_DATA=true` it goes through the same
  validation and persistence path and is flagged `is_demo`, so demo-vs-real labelling comes from data
  provenance rather than UI special cases. Production services never contain fake responses.
* **Internal consistency by construction** (demo dataset).
  * Price paths are deterministic (fixed seeds, fixed as-of date 2026-10-23). They are built from shared
    factors with regime drifts plus a mean-reverting deviation, pinned to catalog endpoints.
  * Derived instruments are computed, not sampled: USD/CZK = EUR/CZK ÷ EUR/USD, SPY/QQQ track their
    indices, and TLT is priced from US10Y via duration.
  * News **facts are specifications** (`{"kind": "return", "instrument": "NVDA", …}`) resolved against
    stored data at read time, so they can't disagree with charts. Calendar previous/actual values come
    from the indicator series. P/E, market cap and dividend yield are derived from the latest price.
  * Anomalies are detected from the data, not authored.
* **Honest comparisons.** Prices are rebased to 100. Yields are never rebased: they are shown as bp
  changes on their own chart. Mixed currencies, calendar alignment (crypto sampled on weekday dates),
  forward-filled gaps, short histories and FX quote direction are surfaced as explicit warnings.
  Periods longer than the available history return *missing*, never a partial figure.
* **Single axis only.** No dual-axis charts; series of different units go to separate charts.
* **Provenance carries time, cadence and staleness.** Every `provenance` object has the observation date
  (`as_of`), the retrieval time (`retrieved_at`), the update cadence and, for non-demo sources only, an
  `age_days`/`stale` flag computed against that cadence (`services/market.py::staleness`). Simulated data
  is never reported as "stale"; it is labelled simulated instead.
* **Connections are links, not claims.** Instrument pages list macro indicators tagged `linked` (referenced by
  an intelligence item or event that mentions the instrument) or `region` (same region only). Dashboard
  anomalies show how many intelligence items mention the instrument, never a cause for the move.
* **Graceful degradation.** API unreachable → clear error with retry. Missing tour target → the tour card
  stays usable. Bad `localStorage` → defaults. Provider failure → last good data kept and the error logged.

## Official series with metadata (ČNB ARAD)

`providers/arad.py` is a scheduled provider that also returns `series_meta` (external id, official name, unit as
published, ARAD update date, period range, status), stored in `series_metadata`. The pipeline builds it with what is
already stored, so a refresh downloads observations only when ARAD reports a newer update. Observations live in
`indicator_observations` (category `housing_finance`, kept out of the macro lists); derived figures are computed at
read time in `services/housing_finance.py`.

## News

News providers return `NewsRecord`s with `news_mode="merge"`: the pipeline classifies them, upserts by stable id
(keeping the first-seen time), skips a second copy of a URL from the same source, and applies the source's retention
window (saved articles excepted). A separate loop polls news every `NEWS_REFRESH_MINUTES`; after a refresh, stored
articles are re-classified and re-clustered. The feed API (`api/news.py`, `services/news_feed.py`) reads storage only.

## On-demand providers (property listings)

Scheduled providers (`providers/*`, run by `ingestion/pipeline.py`) store normalised series. Realitní pes is different:
its quota is small, so it is queried only when a user asks, through `services/listings.py`:

* `providers/realitnipes.py` validates queries against the documented parameters (invalid ones are never sent),
  classifies errors, retries only transient failures (bounded, exponential backoff with jitter) and normalises records.
* `services/listings.py` caches answers in `provider_cache` (shared, keyed by endpoint + canonical query), holds a
  per-key lock so concurrent identical requests make one upstream call, records connection and quota in
  `provider_status` from response headers, refuses uncached requests at the quota reserve, and serves the last
  cached answer labelled CACHED/STALE when the provider fails.
* Listing data never enters `re_series`: asking prices stay separate from official transaction statistics.
* `saved_properties` holds user bookmarks with the same ownership rules as watchlists.

## Adding a provider

1. Create `backend/app/providers/<name>.py` implementing `Provider.fetch() -> ProviderBundle` with a
   `SourceInfo` (`is_demo=False`, correct `kind`/`freshness`/`license_note`).
2. Keep secrets in `backend/.env` (read through `app/config.py`), never in the frontend.
   Subclass `HttpProvider` for rate limiting and error mapping, and declare `covers_instruments` /
   `covers_indicators` so the UI can say when the source failed, and so the purge keeps the instruments it covers.
3. Register it in `ingestion/pipeline.py::real_providers()` behind a setting, and in
   `services/coverage.py::PROVIDER_CLASSES`.
4. Add parser tests against responses recorded from the live API (see `tests/test_real_providers.py` and
   `tests/fixtures/`). The test suite never calls the network.

A provider that supplies bars for an existing instrument **replaces** that instrument's series and
provenance, so one series never mixes sources.

## Not yet built (deliberately)

Scheduled ingestion beyond the start-up/background refresh, real-time streaming, portfolio accounting,
alerts, LLM-generated analysis, and keyed providers (equities, fundamentals, news, FRED, CNB ARAD). See the
Workspace roadmap panel and `DATA_SOURCES.md`.
