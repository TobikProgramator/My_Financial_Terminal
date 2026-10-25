# Data sources, licensing and integration plan

> **Status of this build:** FX, government bond yields (US, German), crypto, oil and gas prices, US,
> euro-area and Czech macro statistics, policy rates and central-bank press releases come from **real public
> sources that need no API key**, verified against the live endpoints on 24 Oct 2026. US stocks, ETFs and
> company fundamentals are real once a free Twelve Data key is set (fundamentals from SEC EDGAR). Index levels
> are copyrighted, so they are off by default. **The app shows real data only**: instruments, indicators and
> sections without a working source are not shown. The deterministic demo dataset is used only by the test
> suites (`DEMO_DATA=true`).
>
> Provider terms, quotas and endpoints change often. Re-verify them before any production use.

## Data modes

| Mode | Meaning | Where it applies |
|---|---|---|
| **Live** | Real-time quotes | Not available in this build: no real-time source is integrated, and nothing is labelled live. |
| **End of day / delayed** | Real observations, one per day after the close or fixing | CNB, ECB, US Treasury, CoinGecko daily snapshots |
| **Official · periodic** | Official statistics released monthly or quarterly, subject to revision | Eurostat |
| **Simulated** | Deterministic demonstration data | Tests only (`DEMO_DATA=true`) |

A series appears **only after a successful, validated fetch**. If a provider fails, the last good data stays,
every affected page shows "*source* failed", the top bar shows the number of failed sources, and *Data &
sources* shows the error. Nothing is filled in with simulated values.

At start-up with `DEMO_DATA=false` (the default), any simulated rows left in the database are purged
(`python -m app.cli purge-demo` does the same by hand): simulated prices, observations, news, calendar events
and property data are deleted, and instruments or indicators that no enabled source covers are removed,
together with their watchlist entries (research notes keep their text). Names, sectors and descriptions of
covered instruments come from a reference catalogue (`providers/catalog.py`) that carries no figures.

In demo mode (tests), simulated content is never paired with real numbers: simulated news facts and calendar
values that refer to a real series are withheld, betas between real and simulated series are not computed,
and comparisons that mix the two say so.

## Implemented

| Source | Adapter | Series | Freshness | Notes |
|---|---|---|---|---|
| Demo dataset | `providers/demo/` | Tests only (`DEMO_DATA=true`) | Fixed as-of 23 Oct 2026 | Deterministic, simulated, always labelled. |
| Reference catalogue | `providers/catalog.py` | Names, sectors, exchanges and descriptions of covered instruments and indicators | Static | No prices, statistics or numeric profile fields. |
| Czech National Bank – FX fixing | `providers/cnb.py` | EUR/CZK, USD/CZK | End of day (~14:30 CET, business days) | Public text files, no key. Attribution required. |
| European Central Bank – Data Portal | `providers/ecb.py` | EUR/USD; USD/JPY *derived* (JPY per EUR ÷ USD per EUR, only where both exist); ECB deposit facility rate (stored at change dates) | End of day (reference rates ~16:00 CET) | SDMX REST CSV, no key. Reuse with attribution. |
| US Treasury – daily par yield curve | `providers/treasury.py` | US 2Y, US 10Y | End of day | CSV by year, no key. Public domain. |
| CoinGecko – public API | `providers/coingecko.py` | BTC, ETH, SOL | Daily snapshot at 00:00 UTC | No key. **Public tier: last 365 days only** (longer windows return 401) and multi-day OHLC candles only, so bars are close + volume with no open/high/low; candles are not offered for crypto. Attribution required; rate-limited (the adapter waits 2.5 s between calls). |
| FRED (St. Louis Fed) – US macro | `providers/fred.py` | US CPI y/y (computed from BLS CPI-U NSA, one decimal like BLS), unemployment rate, payroll change (computed from the level), real GDP q/q saar (BEA), Fed funds target upper bound (stored at change dates) | Periodic | `fredgraph.csv`, no key. Public-domain US government data. FRED stalls unfamiliar User-Agents, so this adapter identifies itself with the HTTP library's token plus the app name. |
| FRED – EIA energy | `providers/fred.py` | Brent (Europe spot FOB), WTI (Cushing spot), Henry Hub gas spot | Delayed (EIA publishes several days behind; stale after 12 days) | Spot prices, **not** the futures contracts the demo catalogue described; the instruments' description and benchmark are corrected on ingestion. Closes only. |
| FRED – index levels | `providers/fred.py` | S&P 500 (10 years), Dow Jones, Nasdaq-100 | End of day | Behind `ENABLE_LICENSED_INDICES` (off by default): copyrighted by S&P DJI and Nasdaq. Personal, local use only. Closes only. |
| STOXX | `providers/indices.py` | Euro Stoxx 50, DAX | End of day | Official `h_3m*.txt` files: **rolling three months**, merged run by run so history accumulates. `ENABLE_LICENSED_INDICES`; copyrighted by STOXX/Qontigo. Closes only. |
| Nikkei Inc. | `providers/indices.py` | Nikkei 225 OHLC since 2023 | End of day | Official CSV. `ENABLE_LICENSED_INDICES`; copyrighted by Nikkei. Cross-checked against FRED's copy (identical closes). |
| Prague Stock Exchange | `providers/pse.py` | ČEZ, Komerční banka, Erste Group, MONETA: daily OHLCV | End of day (published ~2 h after the close) | Official price list on `ftp.pse.cz/Results.ak`, **free of charge and freely disseminable** per the PSE. One zip per trading day: the first run backfills `HISTORY_YEARS`, later runs fetch only new days. Not adjusted for dividends. |
| CNB – repo rate | `providers/cnb.py` | CNB two-week repo rate since 1995, by effective date | End of day | Public text file. |
| Deutsche Bundesbank | `providers/bundesbank.py` | German 10-year yield | End of day | Term-structure (Svensson) estimate at exactly 10 years: close to, not identical with, the benchmark Bund. Described as such in the app. |
| Czech Statistical Office (ČSÚ) | `providers/czso.py` | Czech CPI, year on year; regional flat and house prices, flat price index and wages (see *Czech real estate*) | Periodic | DataStat API, preset `WCEN01T04`: **last 12 months only**, so the series covers only a year. |
| Official releases | `providers/press.py` | ECB, Federal Reserve Board (all press releases), CNB, Czech Statistical Office (quick information, EN), European Commission press corner, ESMA, U.S. SEC | Delayed (polled every `NEWS_REFRESH_MINUTES`) | Official RSS feeds, each verified. Headline, the feed's excerpt, publication time (UTC) and link only. ČSÚ items carry only a release day: stored with precision "date", no time invented. Eurostat's news RSS stopped in 2021 and is not used. |
| Finnhub (key) | `providers/finnhub.py` | Market news (general, forex, crypto, merger) and company news for US stocks on watchlists | Delayed (polled) | `X-Finnhub-Token` header; incremental via `minId`. Personal-use plans; no redistribution; deleted after `FINNHUB_RETENTION_DAYS` (14) and entirely when the key is removed. Headline, provider summary, link, image URL (not downloaded). |
| Twelve Data (key) | `providers/twelvedata.py` | AAPL, MSFT, NVDA, AMZN, GOOGL, TSLA, JPM, XOM, SPY, QQQ, TLT, EEM | End of day, refreshed daily | Needs `TWELVE_DATA_API_KEY` (free: 800 requests/day, 8/minute). Split-adjusted by the provider; the first run loads full history, later runs fetch 30 sessions and merge. Symbols the plan refuses, or quoted in the wrong currency, are logged and skipped. European listings (Xetra, Euronext) need a paid plan and are not requested. With this key set, Alpha Vantage is not used. Verified with Twelve Data's `demo` key (AAPL). |
| Alpha Vantage (key) | `providers/alphavantage.py` | Fallback prices for the same US stocks/ETFs when no Twelve Data key is set | End of day | Free tier (verified with a real key): `outputsize=full` and `OVERVIEW` are **premium**, so only the last 100 sessions are available (merged, history accumulates) and no fundamentals. Prices are split-adjusted by the adapter from `SPLITS`; a symbol without split data is skipped, not stored unadjusted. 25 requests/day, 2 per instrument, tracked in `data/alphavantage_usage.json`. |
| SEC EDGAR (XBRL company facts) | `providers/sec.py` | Fundamentals for AAPL, MSFT, NVDA, AMZN, GOOGL, TSLA, JPM, XOM: diluted EPS (TTM), shares outstanding, revenue (TTM), net margin, revenue growth (latest quarter y/y), dividends per share (TTM) | Periodic (as filed) | No key; identifies itself in the User-Agent as the SEC requires. TTM = last fiscal year + current YTD − prior-year YTD (any fiscal calendar; EPS approximate). Shares: cover-page figure, or balance-sheet figure when not tagged (Alphabet), summed across classes. A missing dividend tag is shown as unknown, never zero. Attached only to stocks whose price is real, so a ratio never mixes sources. |
| Eurostat | `providers/eurostat.py` | Czech house price index (`prc_hpi_q`, national, quarterly); euro-area HICP, Czech HICP (`prc_hicp_minr`, ECOICOP v2 — the old `prc_hicp_manr` ends in 2025), Czech and euro-area real GDP y/y (`namq_10_gdp`, SCA), Czech unemployment (ILO, SA) | Periodic (monthly/quarterly), revised | JSON-stat, no key. Czech HICP differs from the national CPI published by the Czech Statistical Office (`providers/czso.py`). |

Configuration (`backend/.env`): `ENABLE_CNB_FX`, `ENABLE_ECB`, `ENABLE_TREASURY`, `ENABLE_COINGECKO`,
`ENABLE_EUROSTAT` (all `true` by default), `HISTORY_YEARS` (5) and `REFRESH_AFTER_HOURS` (12). Sources older
than the refresh window are re-fetched in the background at API start-up and re-checked every `REFRESH_INTERVAL_MINUTES` (60) while the API runs; refresh manually with
`python -m app.cli refresh` or *Data & sources → Refresh now* (`POST /api/refresh`).

Staleness: a real series is flagged **Stale** when its latest observation is older than its cadence allows
(daily data: 4 days; monthly statistics: 100 days and quarterly: 230 days from the period start, because they
are published weeks after the period; policy rates: since the source last confirmed them).

## Gaps that remain

| Data | Status | What is needed |
|---|---|---|
| US stocks and ETFs (prices) | Real **with** `TWELVE_DATA_API_KEY` (or Alpha Vantage: 100 days, accumulating) | A free key: https://twelvedata.com/pricing |
| US company fundamentals | Real (SEC EDGAR, no key) once the stock's price is real | — |
| SAP, ASML, VWCE | Removed | European listings are not on the Twelve Data free plan (HTTP 404) and Alpha Vantage's free tier; a paid plan with Xetra/Euronext. |
| S&P 500, Dow, Nasdaq-100, Euro Stoxx 50, DAX, Nikkei 225 | Real with `ENABLE_LICENSED_INDICES=true` | Personal use only; a licence from the index owner for anything shared. |
| FTSE 100 | Removed | No free official download from FTSE Russell; needs a licensed feed. |
| PX index | Removed | The PSE publishes PX values only on its website behind an anti-bot check (not scraped); the free price list has shares, not indices. PSE's paid data products cover it. |
| Gold, silver, copper, wheat | Removed | LBMA (gold/silver) and exchange settlement prices are licensed; FRED only has monthly IMF averages, which would not be daily prices. |
| GBP/USD, USD/CHF | Removed | Can be added from ECB reference rates (same adapter pattern). |
| Czech 10-year yield, Czech mortgage rates | Removed | CNB ARAD (API key). The ECB publishes only a monthly convergence yield, which does not fit a daily instrument. |
| Economic calendar (release dates, consensus) | Not shown (the Calendar page shows macro indicators only) | Release dates: FRED API (free key) or the agencies' release calendars. **Consensus forecasts are proprietary** everywhere. |
| Full article text, licensed newswires | Not stored | Only headlines, excerpts and links are kept; full text would need publisher rights. |
| Official Czech rents and rental yields | Not available | No official regional series; asking rents come from Realitní pes (below). |
| AI analysis | Not connected | An LLM provider. Template text is labelled with its method and never presented as AI. |

## Candidate integrations (not implemented)

### Equities, ETFs, indices
| Provider | Access | Caveats |
|---|---|---|
| Alpha Vantage | Free key; very low daily quota on the free tier | Index levels are limited; redistribution restricted; mostly end of day on the free tier. |
| Twelve Data, Finnhub, Polygon-style vendors | Free tiers with per-minute limits; paid tiers for real-time | Real-time exchange data requires exchange licences/fees; display vs. redistribution terms differ. |
| Stooq CSV | Free, unofficial | No SLA or formal licence; suitable for prototypes only. |
| Prague Stock Exchange (PX, ČEZ, KB, …) | Official data products are licensed | Free delayed quotes on the website are not an API. |

*Index levels (S&P 500, Euro Stoxx 50, DAX…) are trademarks and their data is licensed by the index
provider. Even end-of-day redistribution usually needs a licence.*

### Crypto
CoinGecko is implemented (above). CoinMarketCap and paid CoinGecko tiers add longer history and daily OHLC;
exchange APIs (e.g. Binance, Kraken) are free for market data but each covers only its own venue.

### Commodities & FX
LBMA gold/silver prices are licensed; ECB euro reference rates (daily, free) and CNB fixings (above) are
good official FX sources; futures settlement prices (ICE, CME) require licences for redistribution.

### Rates & macro
| Data | Source | Notes |
|---|---|---|
| US Treasury yields, US CPI, payrolls, GDP | FRED API (free key), US Treasury, BLS, BEA | Some FRED series carry third-party copyright; check each series' notes. |
| Euro-area HICP, GDP, ECB policy rates, Bund yields | ECB Data Portal, Eurostat (free) | Bund yields via ECB/Bundesbank statistics. |
| Czech CPI, GDP, unemployment, wages | ČSÚ open data (DataStat API) | Open licence; publication calendar available for the economic calendar. |
| CNB repo rate, CZ bond yields, mortgage rates | CNB ARAD time-series database (free) | New-loan rates for house purchase come from MFI statistics. |
| Release calendar & consensus | Official calendars (BLS, Eurostat, ČSÚ, CNB, ECB, Fed) | **Consensus forecasts are proprietary** (Bloomberg, Reuters polls). Free sources rarely provide them. |

### News / intelligence
Licensed news APIs (Reuters, Dow Jones, Benzinga, NewsAPI-style aggregators) restrict storage and display
of full text. A compliant design stores headline, timestamp, source and link, plus *our own* computed facts.
Interpretations must stay attributed, and generated analysis must be labelled with model and prompt version.
The data model (`news_items.facts`, `interpretations`, `analysis_method`) already separates these.

### Czech real estate

| Metric | Status | Source and caveats |
|---|---|---|
| Average purchase price per m², flats and family houses, by region | **Real**, annual since 2019 (`CEN0402T02`) | ČSÚ from land-registry (ČÚZK) transactions: realised, not asking, prices. An average of what sold, so it moves with the mix of properties too. |
| Flat price index (2015 = 100), by region | **Real**, quarterly since 2015 (`CEN0401T02`) | Same registry data; published roughly three quarters after the quarter (flagged stale after 460 days). |
| House price index, all dwellings, Czechia and neighbours | **Real**, quarterly (Eurostat `prc_hpi_q`) | CZ, SK, PL, AT, DE, HU and EU27, harmonised; levels are comparable only as change since 2015. Fresher than the regional data. |
| Average gross monthly wage, by region | **Real**, annual (`WREG0303`) | The preset carries 2019 and the last three years only. |
| Price-to-income | **Derived** | 70 m² flat at the average price ÷ 12 months of the regional average wage, same year only. Wages are per employee, not household income. |
| New mortgage rate | **Real**, monthly (ECB `MIR/M.CZ.B.A2C.A.R.A.2250.CZK.N`) | The CNB's own MFI statistic (source agency CZ2), redistributed by the ECB Data Portal without a key: annualised agreed rate on new CZK loans for house purchase, all fixations. Indicator `CZ_MORTGAGE`; also prefills the calculator. CNB ARAD has the same data but needs a key. |
| Asking sale prices and asking rents | **Real, on demand** (Realitní pes, below) | Advertised prices, never mixed with the transaction statistics above; sample statistics describe one retrieved page only. |
| Official rent per m², rental yield | Not available | No official regional rent series (ČSÚ: national CPI rent index only). The Rental analysis yield is an estimate from asking prices, labelled as such. |
| History of asking prices by area | Not built | Realitní pes keeps history only on paid plans; this app does not build its own from repeated snapshots. Per-listing price history comes from the provider's detail endpoint. |

### ČNB ARAD (housing finance, scheduled)

| | |
|---|---|
| Adapter | `providers/arad.py`; derived figures in `services/housing_finance.py`; `GET /api/real-estate/housing-finance` (reads storage only) |
| API | ARAD-REST-API v1.4 (`https://www.cnb.cz/aradb/api/v1`, specification PDF linked from the ARAD docs): `/updates`, `/indicators`, `/data`. Semicolon-separated text in Windows-1250; periods `YYYYMMDD`; `decimal_separator=point` requested. |
| Auth | `CNB_ARAD_API_KEY`, sent as the `api_key` **query parameter** (the only documented method). Every URL is redacted in errors and logs; the key never reaches the browser. |
| Load | Each refresh makes one `/updates` call for all six series; `/indicators` and one `/data` call follow only when ARAD reports a newer update or a series has no data yet. Full history from 2003 is a few kB per series. |
| Series (to be confirmed against ARAD metadata at first retrieval) | Households incl. NPISH, loans for house purchase, CZK, banks incl. building societies, new business, monthly. Volume (CZK millions as published): `SMIRNOOBUVMOBJ305CZK011111` all new business, `…013111` pure new loans incl. top-ups, `…012111` refinancing, `…014111` other new agreements. Average agreed rate (% p.a.): `SMIRNOOBUVMIRS305CZK011111` all new business, `…013111` pure new loans. `…013111` and `…014111` are documented in third-party listings of ARAD; `…011111` and `…012111` follow ARAD's coding of the same table. The adapter checks every code in `/indicators` (exists, monthly, CZK or %) and marks a mismatch as unavailable or incompatible; nothing is substituted. |
| Not available | Number of new housing loans and therefore average loan size: not in ARAD's interest-rate statistics. Bank-association counts (Hypomonitor) use a different survey and are not mixed in. |
| Derived here | Month-on-month and year-on-year change (only against the exact earlier month, never from zero), 3-month average and 12-month total (only over complete consecutive months), category shares (only when the parts add up to the total within 1%), quarterly lending rebased against ČSÚ and Eurostat price indices. |
| Attribution | "Source: ČNB ARAD" with a link to ARAD on every panel; transformations are stated, per the [ARAD data use rules](https://www.cnb.cz/arad/docs/en/guide/rules.html). |
| Without a key | The view explains the setup and shows the same CNB new-mortgage-rate statistic redistributed by the ECB, labelled as such. |

### Realitní pes (property listings, on demand)

| | |
|---|---|
| Adapter | `providers/realitnipes.py` (HTTP, validation, errors, normalisation); `services/listings.py` (cache, de-duplication, quota); `api/listings.py` |
| Endpoints | `GET /v1/offers` (search, cursor paged, max 50), `GET /v1/offers/{id}` (portal links, per-portal price history), `GET /v1/me` (plan and usage). Verified against `https://api.realitni-pes.cz/openapi.json` v1.0.0. |
| Auth | `REALITNI_PES_API_TOKEN` in `backend/.env`, sent only as `Authorization: Bearer` from the backend. Never in URLs, logs, errors or the browser. |
| Quota | 10 (Čmuchal), 100, 500 or 1,000 requests a month; every page and `/v1/me` counts. Read from `X-RateLimit-*` on every response (free) and from `/v1/me` on *Test connection* (one request, at most every 10 minutes). Uncached requests stop when `REALITNI_PES_RESERVE_REQUESTS` (1) remain. |
| Calls | Only after a user action: search, next page, open a listing, refresh, test. Nothing on a schedule, on page load or for dashboards. Identical requests share one cached answer (24 h searches, 72 h details) across users; concurrent identical requests wait for one upstream call. 5xx and timeouts retry twice with exponential backoff and jitter; 4xx and 429 never retry. |
| Freshness | CURRENT (fetched for this request), CACHED (reused), STALE (older than 72 h), UNAVAILABLE (error, no cached answer). When the provider fails, the last cached answer is served with the reason. |
| Images | The API returns none. |
| Terms | The provider's terms (VOP, 30 Sep 2025) do not address API data reuse, caching or redistribution; clause 3.2 forbids letting third parties use your account. Treat a deployment with a personal token as personal use; ask the provider before exposing it to others or storing listings long term. Only bookmarks (a few fields as saved) are stored, plus the response cache. |

### Intelligence feed processing

* **Classification** (`services/news_classify.py`): deterministic keyword rules plus each feed's own labels; topics
  (12), regions, linked instruments (provider tickers and name aliases) and indicators, source tier. No AI service.
* **Stories** (`services/news_cluster.py`): same canonical URL, near-identical headlines, or similar headlines that
  share a named company/instrument within 48 h. Copies (same URL, aggregators, identical excerpt) never count as
  independent coverage; sharing a company alone never merges stories.
* **Ranking** (`services/news_rank.py`): documented weighted score (recency with an 18 h half-life, importance,
  source tier, market link, user relevance, event proximity, independent corroboration, novelty), shown per story.
* **Analysis**: rule-based from the headline and excerpt only, labelled as platform analysis and never attributed
  to the publisher. Observed price changes are shown over a stated period, never as a cause.

## Integration principles

1. Keys live in `backend/.env` and are never shipped to the browser.
2. Each adapter declares `freshness` honestly (end-of-day data is never labelled "live").
3. Rate limits are enforced client-side (`RateLimiter`), and responses are cached in the DB, so the UI never
   calls providers directly.
4. Any failure falls back to the last good data and is visible in the ingestion log.
