<div align="center">

# TS Financial Intelligence

**One place to understand the financial world.**

A research terminal that brings equities, ETFs, crypto, commodities, currencies, government bond yields,
macro indicators, market intelligence and Czech residential real estate together in one application,
built on **real, official data** and designed to teach as it shows.

![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy_2-D71F00?logo=sqlalchemy&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?logo=tailwindcss&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)

</div>

---

## Highlights

- **Real data only.** End-of-day and official figures from public sources: CNB and ECB rates, US Treasury and
  Bundesbank yields, CoinGecko, EIA, FRED/BLS/BEA, Eurostat, ČSÚ, Prague Stock Exchange, SEC EDGAR and central-bank
  press releases. Nothing is simulated or labelled live. If a source fails, the last good data stays and says so.
- **Provenance everywhere.** Every number shows its source, retrieval time and whether it is a fact, an
  interpretation or generated analysis.
- **Cross-asset research.** Class-aware asset pages, comparisons of up to 8 instruments with FX conversion, rolling
  correlation and risk metrics. Bond yields are always handled in percent and basis points, never as returns.
- **Market intelligence.** Official releases and news grouped into stories, ranked by a transparent relevance score,
  with a daily briefing.
- **Czech real estate.** Regional prices and price-to-income, Eurostat house price indices, ČNB mortgage data,
  listing search, rental yields and an investment calculator.
- **Guided onboarding.** A ~4-minute interactive tour across the real screens. The spotlighted components stay usable.
- **Personal accounts.** Google OAuth sign-in with isolated watchlists, comparisons, notes and preferences, JSON
  export and account deletion.

## Quick start

Requirements: **Python 3.11+**, **Node.js 20+** (22 recommended). SQLite is used by default; PostgreSQL is optional.

```bash
make setup     # backend venv + deps, frontend deps, database migration + first data load
make dev       # API on :8000, web app on :5173
```

Open **http://localhost:5173** and choose **Start guided tour** or **Explore dashboard**.

> [!NOTE]
> macOS ships Python 3.9, which is too old. Install a newer one with `brew install python@3.12`.
> `make setup` finds a suitable interpreter automatically, or takes `make setup PYTHON=/path/to/python`.

<details>
<summary><b>Without make</b></summary>

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/python -m app.cli init                     # migrate + load real data (also happens on start)
.venv/bin/uvicorn app.main:app --port 8000 --reload

# frontend (second terminal)
cd frontend
npm ci
npx vite --port 5173                                 # proxies /api to :8000
```
</details>

<details>
<summary><b>Using PostgreSQL</b></summary>

```bash
make db-up                                            # docker compose: postgres:16 on :5432
# in backend/.env
DATABASE_URL=postgresql+psycopg://fi:fi@localhost:5432/fi
make seed
```
</details>

### Optional API keys

Most sources need no key. Add these to `backend/.env` to unlock more:

| Variable | Unlocks |
|---|---|
| `TWELVE_DATA_API_KEY` | US stocks and ETFs (free tier; Alpha Vantage is a fallback) |
| `FINNHUB_API_KEY` | News in the Intelligence feed |
| `CNB_ARAD_API_KEY` | ČNB housing-loan statistics |
| `REALITNI_PES_API_TOKEN` | Czech property listing search (small monthly quota, fetched only on demand) |
| `ENABLE_LICENSED_INDICES=true` | Index levels, for personal use |

Instruments and sections without a working source (e.g. gold, FTSE 100, Czech rents) are hidden rather than
faked. See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for full coverage and gaps.

## What's in the app

| Section | What it does |
|---|---|
| **Overview** | Dashboard (performance chart, snapshot, cross-asset heat-map, anomalies, macro, intelligence, watchlist; customisable panels), plus *Cross-asset*, *Movers*, *Macro*, *Briefing* and *Watchlist* views. |
| **Markets** | Searchable, filterable, sortable directory of every instrument with a working source, with column selection and saved views. |
| **Asset pages** | Line, area, candle and OHLC charts (daily/weekly/monthly, SMA 20/50/200, volume, up to MAX history), performance, risk statistics (volatility, drawdown, beta, z-score), price-derived fundamentals, class-specific profiles, related news, notes and provenance. |
| **Compare** | Up to 8 instruments: rebased, absolute and benchmark-relative performance, rolling correlation (21–252 days), optional USD/EUR/CZK conversion, a correlation matrix and explicit caveats. |
| **Watchlists** | Create, rename and edit lists; one-click compare. |
| **Intelligence** | Official releases (ECB, Fed, CNB, ČSÚ, European Commission, ESMA, SEC) and news, polled every 15 minutes, grouped into stories and ranked by relevance. Saved views, followed topics and a daily briefing. |
| **Calendar & macro** | Macro indicators with history, related instruments and press releases. |
| **Real estate** | Market overview, property search with price history, regional analysis, housing finance, rental yields and an investment calculator (NOI, mortgage, cash flow, sensitivity tables). |
| **Workspace** | Saved comparisons, watchlists and research notes, plus a roadmap of planned features. |
| **Data & sources** | Every source with its status, last retrieval, errors and licence; manual refresh and ingestion log. |
| **Account** | Google profile, preferences (currency, region, landing page, timeframe, chart type), data export and account deletion. |

Shortcut: `Ctrl K` / `⌘K` or `/` opens global search.

<details>
<summary><b>Guided tour details</b></summary>

- Walks through market overview, asset research, comparison, watchlists, intelligence, macro and the workspace.
  Steps for sections without real data are skipped.
- Each step opens the real screen and spotlights a component, which stays interactive.
- Progress bar, **Back / Next**, **Skip tour**, and keyboard `←` `→` `Esc`.
- Progress is stored in `localStorage`, so a reload resumes mid-tour and a finished tour won't reappear.
- Replay any time from the sidebar, or reset everything under *Data & sources → Reset workspace & restart onboarding*.
</details>

## Accounts and Google OAuth

Sign-in is via **Google OAuth 2.0 / OpenID Connect** only. Signed-in users own their watchlists, comparisons, notes
and preferences, isolated by backend ownership checks. Guests get a shared starter workspace on real data.

<details>
<summary><b>Setting up Google Sign-In</b></summary>

1. In the [Google Cloud Console](https://console.cloud.google.com/), open **APIs & Services → Credentials**.
2. Configure the **OAuth consent screen** (External; scopes `openid`, `profile`, `email`).
3. **Create Credentials → OAuth Client ID** (Web application):
   - Authorized JavaScript origin: `http://localhost:5173`
   - Authorized redirect URIs: `http://localhost:5173/auth/callback`, `http://localhost:8000/api/auth/google/callback`
4. Add the credentials to `backend/.env`:
   ```bash
   GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="your-client-secret"
   GOOGLE_REDIRECT_URI="http://localhost:5173/auth/callback"
   SESSION_SECRET_KEY="generate-a-strong-secret-key"
   ```
5. Restart the backend.

With `ENABLE_DEV_AUTH=true` (the development default) you can also sign in as simulated local test accounts to
try data isolation, preferences, export and deletion without Google credentials.
</details>

## Architecture

```
backend/   FastAPI, SQLAlchemy 2, Alembic migrations, data providers, ingestion pipeline, services, pytest suite
frontend/  React 19 + TypeScript + Vite + Tailwind CSS 4, lightweight-charts, TanStack Query, Vitest, Playwright e2e
docs/      ARCHITECTURE.md, DATA_SOURCES.md
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)

## Tests and checks

```bash
make test        # backend pytest (providers via recorded fixtures and mocks) + frontend vitest
make lint        # ruff, tsc, eslint
make build       # production frontend build
make e2e         # Playwright browser journeys incl. the full guided tour (own servers on :8100/:5180, DEMO_DATA=true)
```

Backend tests also run against PostgreSQL: `TEST_DATABASE_URL=postgresql+psycopg://… pytest`.
A deterministic demo dataset (`DEMO_DATA=true`) exists for the test suites only.

## Disclaimer

Nothing here is investment advice. Data is end of day or periodic, may be delayed or revised, and is subject to each
provider's terms (see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)).
