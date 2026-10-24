# TS Financial Intelligence

**One place to understand the financial world.** A research terminal that brings equities, ETFs, crypto,
commodities, currencies, government bond yields, macroeconomic indicators, an economic calendar, market
intelligence and Czech residential real estate together in one application.

The first version runs entirely on a **deterministic, clearly labelled demonstration dataset**, so it works
offline with no API keys. Every simulated value carries a `SIMULATED` label, and a persistent *Demo mode*
indicator stays visible while demo data is in use.

## Quick start

Requirements: **Python 3.11+** (the macOS system Python 3.9 is too old: `brew install python@3.12`), Node.js 20+ (22 recommended). PostgreSQL is optional; SQLite is used by default. `make setup` finds a suitable Python automatically and tells you if there is none.

```bash
make setup     # backend venv + deps, frontend deps, database migration + demo seed
make dev       # API on :8000, web app on :5173
```

Open **http://localhost:5173**. On first launch you'll see a welcome screen with two choices:
**Start interactive demo** (about a 4-minute guided tour) or **Explore dashboard**.

<details>
<summary>Without make</summary>

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/python -m app.cli init                     # migrate + seed (also happens automatically on start)
.venv/bin/uvicorn app.main:app --port 8000 --reload

# frontend (second terminal)
cd frontend
npm ci
npx vite --port 5173                                 # proxies /api to :8000
```
</details>

### Using PostgreSQL

```bash
make db-up                                            # docker compose: postgres:16 on :5432
# backend/.env
DATABASE_URL=postgresql+psycopg://fi:fi@localhost:5432/fi
make seed
```

## Exploring the guided demo

* **First launch** → *Start interactive demo*. The tour has 17 steps across 8 chapters: market overview,
  asset research, comparison, watchlists, market intelligence, economic calendar, Czech real estate and
  the research workspace.
* Each step opens the **real screen** and spotlights the relevant component. The spotlighted area stays
  interactive, so you can, for example, switch the chart range while the step is open.
* Controls: progress bar and step counter, **Back / Next**, **Skip tour**, keyboard `←` `→` `Esc`.
* Progress and completion are stored in `localStorage`: a finished or skipped tour won't reappear, and a
  reload mid-tour resumes where you left off.
* **Replay** any time from the sidebar (*Replay guided tour*).
* **Restart the whole demo** under *Data & sources → Reset demo & restart onboarding*. This restores the
  starter watchlists, comparison and note, and shows the welcome screen again.

Useful shortcuts: `Ctrl K` / `⌘K` or `/` opens global search (instruments, indicators, regions).

## What's in the app

| Section | What it does |
|---|---|
| **Overview** | Cross-asset snapshot, multi-horizon performance heat-map, detected anomalies (3σ moves, 52-week highs/lows, volatility spikes), macro indicators, upcoming events, intelligence, watchlist. Panels can be hidden via *Customize*. |
| **Markets** | Searchable, filterable, sortable directory of 48 instruments across 7 asset classes. |
| **Asset pages** | Class-aware research: price/yield chart (line or candles, volume, crosshair), performance, risk statistics (volatility, drawdown, beta, z-score), fundamentals derived from price (market cap, P/E, P/S, dividend yield), ETF/crypto/FX/bond/commodity profiles, related news, events, instruments, notes and provenance. |
| **Compare** | Up to 8 instruments rebased to 100 on an aligned calendar. Yields are plotted separately in basis points. Includes risk/return metrics, a correlation matrix and explicit caveats (mixed currencies, calendar alignment, short history, FX direction). Comparisons can be saved. |
| **Watchlists** | Create, rename, delete; add/remove instruments; one-click compare. Stored in the database. |
| **Intelligence** | Items separate **observations** (computed from stored data at read time, so they always match the charts), **interpretations** (attributed to a named source) and **generated analysis** (labelled with its method), linked to instruments, indicators and events. |
| **Calendar & macro** | Rate decisions, data releases and earnings with previous/consensus/actual and surprises; 13 indicators with history. |
| **Real estate** | 14 Czech regions: price/m², rent/m², gross yield, yield vs. mortgage rate, price-to-income, payment-to-wage, quarterly history since 2016, and the datasets needed to make each metric real. |
| **Workspace** | Saved comparisons, watchlists and research notes, plus a clearly marked *Planned / not yet available* roadmap. |
| **Data & sources** | Sources, freshness, licence notes, ingestion log, optional providers, demo reset. |
| **Account** | Google OAuth profile, personal preferences, data export to JSON, and account deletion. |

## Google OAuth Authentication & User Accounts

TS Financial Intelligence supports personal accounts authenticated **exclusively via Google OAuth 2.0 / OpenID Connect**.

* **User Data Isolation:** Authenticated users own their watchlists, saved comparisons, research notes, and dashboard preferences. Data is strictly isolated across tenants with backend ownership checks.
* **Unauthenticated Demo Mode:** Guests can explore the system with simulated starter data (`user_id is NULL`). Existing demo workflows are preserved.
* **Account Hub (`/account`):** View Google profile details (name, email, verification status, avatar), manage persisted preferences (display currency CZK/EUR/USD, region Czechia/Europe/Global, default landing page, default timeframe, chart type), export personal data to JSON, and permanently delete accounts with full cascade cleanup.

### Google Cloud OAuth Configuration

To enable live Google Sign-In:

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and select or create your project.
2. Navigate to **APIs & Services > Credentials**.
3. Configure the **OAuth consent screen** (User Type: External, Scopes: `openid`, `profile`, `email`).
4. Click **Create Credentials > OAuth Client ID**:
   * **Application type**: Web application
   * **Name**: `TS Financial Intelligence`
   * **Authorized JavaScript origins**:
     * `http://localhost:5173`
   * **Authorized redirect URIs**:
     * `http://localhost:5173/auth/callback`
     * `http://localhost:8000/api/auth/google/callback`
5. Copy your **Client ID** and **Client Secret** into `backend/.env`:
   ```bash
   GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="your-client-secret"
   GOOGLE_REDIRECT_URI="http://localhost:5173/auth/callback"
   SESSION_SECRET_KEY="generate-a-strong-secret-key"
   ```
6. Restart the backend (`make dev` or `uvicorn`). The login modal and `/account` will immediately recognize the configured credentials.

> **Development Mode:** When `ENABLE_DEV_AUTH=true` is set in `backend/.env` (default in development), you can also sign in instantly using simulated local test accounts (e.g., Alex Mercer or Elena Rostova) to test data isolation, preferences, export, and account deletion without active Google Cloud credentials.

## Tests and checks

```bash
make test        # backend pytest (36 tests) + frontend vitest (11 tests)
make lint        # ruff, tsc, eslint
make build       # production frontend build
make e2e         # Playwright: 16 browser journeys incl. the full guided tour (own servers on :8100/:5180)
```

Backend tests also run against PostgreSQL: `TEST_DATABASE_URL=postgresql+psycopg://… pytest`.

## Project layout

```
backend/   FastAPI app, SQLAlchemy models, Alembic migrations, providers, ingestion, services, tests
frontend/  React + TypeScript + Vite + Tailwind, lightweight-charts, TanStack Query, Playwright e2e
docs/      ARCHITECTURE.md, DATA_SOURCES.md
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)

## Disclaimer

Demonstration software. Nothing here is investment advice. Instrument names are used for recognisability
only; all prices, statistics, headlines and property values in the demo dataset are simulated.
