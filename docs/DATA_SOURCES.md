# Data sources, licensing and integration plan

> **Status of this build:** all market data, macro figures, news items and property values are produced by
> the deterministic demo provider (`source_id = demo`) and are labelled as simulated in the UI. The only
> live adapter implemented is the **CNB FX fixing**. It is off by default, and it could not be verified
> against the live endpoint from the build environment (the outbound proxy blocked cnb.cz). Its parser is
> tested against fixtures in the CNB's documented format.
>
> Provider terms, quotas and endpoints change often. The notes below reflect general knowledge at the time
> of writing and **must be re-verified before any production use**.

## Implemented

| Source | Adapter | Data | Freshness | Notes |
|---|---|---|---|---|
| Demo dataset | `providers/demo/` | Everything | Fixed as-of 23 Oct 2026 | Deterministic and simulated. Never presented as live. |
| Czech National Bank – FX fixing | `providers/cnb.py` | EUR/CZK, USD/CZK daily history | Official reference rate, published once per business day (~14:30 CET). End of day, **not real time**. | Public text files, no key. Reuse with attribution is generally permitted; check the CNB's current terms. Enable with `ENABLE_CNB_FX=true` and run `python -m app.cli seed`. On failure the demo series is kept and the error appears under *Data & sources*. |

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
CoinGecko / CoinMarketCap APIs: free demo tiers with attribution requirements and monthly call caps;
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

### Czech real estate (each metric in the UI lists its status)
| Metric | Real source | Caveats |
|---|---|---|
| Asking price / m² | ČSÚ offer-price statistics; listing portals (Sreality, Bezrealitky) | Portals have no open API; terms prohibit scraping and redistribution without a licence. |
| Transaction price / m² | ČSÚ realised-price index (from tax data); ČÚZK price map | Index-only or lagged by several months. |
| Rent / m² | Deloitte Rent Index (quarterly reports); ČSÚ CPI rent component (index only) | Report data is copyrighted, so check reuse terms. |
| Mortgage rate | CNB ARAD; Fincentrum Hypoindex | ARAD is free; Hypoindex is published monthly. |
| Average wage by region | ČSÚ | Quarterly and regional, free. |

## Integration principles

1. Keys live in `backend/.env` and are never shipped to the browser.
2. Each adapter declares `freshness` honestly (end-of-day data is never labelled "live").
3. Rate limits are enforced client-side (`RateLimiter`), and responses are cached in the DB, so the UI never
   calls providers directly.
4. Any failure falls back to the last good data (or demo data) and is visible in the ingestion log.
