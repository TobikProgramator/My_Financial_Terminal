# Architecture

```
 external sources          backend (FastAPI)                                       frontend (React)
 ────────────────   ┌───────────────────────────────────────────────────────┐    ┌──────────────────┐
  DemoProvider ───► │ providers/ ─► ingestion/ ─► persistence ─► services/ ─►│api │ lib/api.ts       │
  CNB FX (opt.) ──► │ (adapters)    validate +     (SQLAlchemy   (analytics, │───►│ TanStack Query   │
  future: equity,   │               provenance     + Alembic)    compare,    │    │ pages/ features/ │
  crypto, news …    │                                            facts …)    │    │ components/      │
                    └───────────────────────────────────────────────────────┘    └──────────────────┘
```

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Provider adapters | `backend/app/providers/` | Talk to one source and return **normalized records** (`ProviderBundle`). No DB access. Declare `SourceInfo` (kind, freshness, licence note, `is_demo`). Client-side rate limiting via `RateLimiter`. Raise `ProviderError` when unavailable. |
| Ingestion | `backend/app/ingestion/pipeline.py` | Runs a provider in its own transaction, validates, persists with `source_id`, logs an `IngestionRun`. On failure it rolls back, records `last_error`, and **keeps existing data** (the demo fallback). |
| Validation | `backend/app/ingestion/validation.py` | Rejects duplicates, future dates, non-finite values, non-positive prices, high < low, negative volume and unknown instruments, and counts the reasons. |
| Persistence | `backend/app/models.py`, `alembic/` | Market data tables (instruments, price bars, indicators, observations, events, news, real estate) carry provenance. User state (watchlists, saved comparisons, notes) is separate and never touched by ingestion. Portable types work on SQLite and PostgreSQL. |
| Services | `backend/app/services/` | Pure analytics (`analytics.py`), an in-process series cache keyed on the latest ingestion run, and domain services: market directory/detail, comparison, dashboard and anomaly detection, intelligence fact resolution, macro/calendar, real estate. |
| API | `backend/app/api/` | Thin routers. `/api/meta` exposes mode (demo/mixed), sources and the ingestion log. |
| Frontend | `frontend/src/` | `lib/` (typed API client, hooks, formatting, safe storage), `components/` (UI primitives, charts), `features/tour`, `features/welcome`, `pages/`. |

## Key design decisions

* **The demo dataset is a provider like any other.** It goes through the same validation and persistence
  path and is flagged `is_demo`, so demo-vs-live labelling comes from data provenance rather than UI
  special cases. Production services never contain fake responses.
* **Internal consistency by construction.**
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
  stays usable. Bad `localStorage` → defaults. Provider failure → demo data kept and the error logged.

## Adding a provider

1. Create `backend/app/providers/<name>.py` implementing `Provider.fetch() -> ProviderBundle` with a
   `SourceInfo` (`is_demo=False`, correct `kind`/`freshness`/`license_note`).
2. Keep secrets in `backend/.env` (read through `app/config.py`), never in the frontend.
3. Register it in `ingestion/pipeline.py::seed()` behind a setting (see `ENABLE_CNB_FX`).
4. Add parser tests with recorded fixtures (see `tests/test_validation_and_providers.py`).

A provider that supplies bars for an existing instrument **replaces** that instrument's series and
provenance, so one series never mixes sources.

## Not yet built (deliberately)

Authentication/multi-user, scheduled ingestion (currently CLI/start-up), real-time streaming, portfolio
accounting, alerts, LLM-generated analysis, and live adapters beyond CNB FX. See the Workspace roadmap
panel and `DATA_SOURCES.md`.
