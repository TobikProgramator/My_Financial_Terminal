# TS Financial Intelligence

**One place to understand the financial world.** A research terminal that brings equities, ETFs, crypto,
commodities, currencies, government bond yields, macroeconomic indicators, an economic calendar, market
intelligence and Czech residential real estate together in one application.

It shows **real end-of-day and official data only**, from public sources that need no API key (CNB and ECB
exchange rates and policy rates, US Treasury and Bundesbank yields, CoinGecko crypto, EIA oil and gas,
FRED/BLS/BEA US macro, Eurostat and ČSÚ inflation, GDP and unemployment, Prague Stock Exchange shares,
SEC EDGAR fundamentals, ECB/Fed/CNB press releases; index levels with `ENABLE_LICENSED_INDICES=true` for
personal use). US stocks and ETFs need a free `TWELVE_DATA_API_KEY` in `backend/.env` (Alpha Vantage is a
fallback). Instruments and sections without a working source (e.g. gold, FTSE 100, the release calendar, Czech
rents) are not shown; nothing is simulated or labelled live. If a source fails, the last good
data stays and says so. The deterministic demo dataset remains for the test suites only (`DEMO_DATA=true`).
See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for coverage and gaps.

## Quick start

Requirements: **Python 3.11+** (the macOS system Python 3.9 is too old: `brew install python@3.12`), Node.js 20+ (22 recommended). PostgreSQL is optional; SQLite is used by default. `make setup` finds a suitable Python automatically and tells you if there is none.

```bash
make setup     # backend venv + deps, frontend deps, database migration + first data load
make dev       # API on :8000, web app on :5173
```

Open **http://localhost:5173**. On first launch you'll see a welcome screen with two choices:
**Start guided tour** (about 4 minutes) or **Explore dashboard**.

<details>
<summary>Without make</summary>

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

### Using PostgreSQL

```bash
make db-up                                            # docker compose: postgres:16 on :5432
# backend/.env
DATABASE_URL=postgresql+psycopg://fi:fi@localhost:5432/fi
make seed
```

## Guided tour

* **First launch** → *Start guided tour*. The tour walks through market overview, asset research,
  comparison, watchlists, market intelligence, macro and the research workspace; steps for sections
  without real data (e.g. calendar events) are skipped.
* Each step opens the **real screen** and spotlights the relevant component. The spotlighted area stays
  interactive, so you can, for example, switch the chart range while the step is open.
* Controls: progress bar and step counter, **Back / Next**, **Skip tour**, keyboard `←` `→` `Esc`.
* Progress and completion are stored in `localStorage`: a finished or skipped tour won't reappear, and a
  reload mid-tour resumes where you left off.
* **Replay** any time from the sidebar (*Replay guided tour*).
* **Restart onboarding** under *Data & sources → Reset workspace & restart onboarding*. This restores the
  starter watchlists, comparison and note, and shows the welcome screen again.

Useful shortcuts: `Ctrl K` / `⌘K` or `/` opens global search (instruments, indicators, regions).

## What's in the app

| Section | What it does |
|---|---|
| **Overview** | Views: *Dashboard* (performance chart, snapshot, cross-asset heat-map, anomalies, macro, events, intelligence, watchlist; panels can be hidden via *Customize*), *Cross-asset*, *Movers* (gainers/losers by %, yields separately by bp), *Macro*, *Briefing* and *Watchlist*. |
| **Markets** | Searchable, filterable, sortable directory of the instruments with a working real source, with column selection and saved views (filters + columns). Yields are ranked separately from price returns. |
| **Asset pages** | Class-aware research: price/yield chart (line, area, candles and OHLC bars where open/high/low exist; daily, weekly or monthly bars; SMA 20/50/200; volume; only the ranges the history covers, up to MAX), performance, risk statistics (volatility, drawdown, beta, z-score), fundamentals derived from price (market cap, P/E, P/S, dividend yield), ETF/crypto/FX/bond/commodity profiles, related news, events, instruments, notes and provenance. |
| **Compare** | Up to 8 instruments: rebased performance, absolute prices, performance relative to a benchmark and rolling correlation (21–252 days), optionally converted to USD, EUR or CZK with same-day FX. Yields are plotted separately in basis points. Risk/return metrics, a correlation matrix and explicit caveats (currencies, conversion sources, calendar alignment, short history, real vs simulated). Presets and saved comparisons. |
| **Watchlists** | Create, rename, delete; add/remove instruments; one-click compare. Stored in the database. |
| **Intelligence** | Live feed of official releases (ECB, Fed, CNB, ČSÚ, European Commission, ESMA, SEC) and Finnhub news (`FINNHUB_API_KEY`), polled every 15 minutes, grouped into stories (copies are not counted as corroboration) and ranked by a transparent relevance score. Filters, search, saved views, followed topics, saved/read/hidden stories per user, a structured article view (as reported / platform analysis / stored data kept apart), a market-context sidebar and a daily briefing of up to five developments. |
| **Calendar & macro** | Macro indicators with history, related instruments and press releases; with demo data also rate decisions, data releases and earnings with previous/consensus/actual and surprises, related instruments with their close-to-close move on the release day (context, not cause); 14 indicators with history, related instruments and news. |
| **Real estate** | Five views. *Overview*: official snapshot, latest retrieved listings, saved properties. *Property search*: Realitní pes listings (asking prices) with the provider's filters, cursor paging, detail with portal links and per-portal price history, bookmarks. *Market analysis*: 14 regions from official statistics (ČSÚ land-registry prices and index, wages, price-to-income), Eurostat house price indices against neighbours, the CNB new-mortgage rate. *Housing finance*: ČNB ARAD new housing loans (volumes by category, rates, MoM/YoY, 3-month and 12-month figures, comparison with price indices; needs `CNB_ARAD_API_KEY`). *Rental analysis*: asking rents vs asking prices with an estimated gross yield when both samples are large enough. *Investment calculator*: yields, NOI, mortgage payment, cash flow, cash-on-cash, sensitivity tables. Listing search needs `REALITNI_PES_API_TOKEN`; every request counts against a small monthly quota, so nothing is fetched automatically. |
| **Workspace** | Saved comparisons, watchlists and research notes, plus a clearly marked *Planned / not yet available* roadmap. |
| **Data & sources** | Every source with its data mode, last retrieval (UTC), errors and licence note; real-provider coverage and *Refresh now*; ingestion log; workspace reset. |
| **Account** | Google OAuth profile, personal preferences, data export to JSON, and account deletion. |

## Google OAuth Authentication & User Accounts

TS Financial Intelligence supports personal accounts authenticated **exclusively via Google OAuth 2.0 / OpenID Connect**.

* **User Data Isolation:** Authenticated users own their watchlists, saved comparisons, research notes, and dashboard preferences. Data is strictly isolated across tenants with backend ownership checks.
* **Guest access:** Guests can explore the app with a shared starter workspace (`user_id is NULL`): watchlists, a comparison and a note, all on real data.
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
make test        # backend pytest (149 tests, providers via recorded fixtures and mocks) + frontend vitest (21 tests)
make lint        # ruff, tsc, eslint
make build       # production frontend build
make e2e         # Playwright: 24 browser journeys incl. the full guided tour (own servers on :8100/:5180, real providers and the listing token off, DEMO_DATA=true)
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

Nothing here is investment advice. Data is end of day or periodic, may be delayed or revised, and is subject
to each provider's terms (see docs/DATA_SOURCES.md). The demo dataset used by the tests is simulated.
