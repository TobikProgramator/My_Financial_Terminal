"""Demonstration market-intelligence items.

These are **not real news**. Headlines describe events that exist only in the simulated dataset.
The structure is what matters: every item separates

* ``facts``           - specifications resolved against stored data at read time (never hand-typed
                        numbers, so they cannot drift from the charts);
* ``interpretations`` - hypotheses attributed to a named (here: fictional) source;
* ``analysis``        - machine-generated commentary, labelled with the method that produced it.
"""

from __future__ import annotations

from datetime import datetime

from app.providers.base import NewsRecord

SOURCE = "Demo Newsroom (simulated)"
DESK = "Demo Research Desk (fictional)"
TEMPLATE = "template:v1 (no language model connected)"


def _f(kind: str, **kw) -> dict:
    return {"kind": kind, **kw}


ITEMS: list[NewsRecord] = [
    NewsRecord(
        "n-chip-rally", "Chip stocks lead as AI-infrastructure demand narrative returns",
        "Semiconductor names outperformed sharply in the simulated session while the broader US index "
        "slipped, widening the gap between AI-exposed stocks and the rest of the market.",
        datetime(2026, 10, 21, 21, 15), "equities", SOURCE,
        related_instruments=["NVDA", "ASML", "NDX", "SPX", "QQQ"],
        related_events=["earn-nvda-2026-11-19"],
        facts=[_f("return", instrument="NVDA", start="2026-10-20", end="2026-10-21"),
               _f("return", instrument="ASML", start="2026-10-20", end="2026-10-21"),
               _f("return", instrument="SPX", start="2026-10-20", end="2026-10-21"),
               _f("high_52w", instrument="NVDA", date="2026-10-21")],
        interpretations=[{"text": "Leadership remains narrow: gains are concentrated in a few AI-linked "
                                  "names, which raises index-concentration risk.", "attributed_to": DESK}],
        analysis="NVDA's move came alongside a smaller rise in ASML, consistent with a sector-wide rather than "
                 "company-specific driver. Compare NVDA against SPX over 1M in the comparison workspace to see "
                 "how far relative performance has stretched. The next scheduled catalyst in the dataset is "
                 "NVIDIA's quarterly report on 19 Nov.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-tsla-results", "Tesla falls after quarterly results disappoint on margins",
        "Shares of the EV maker dropped in the simulated session following its quarterly report.",
        datetime(2026, 10, 22, 21, 30), "equities", SOURCE,
        related_instruments=["TSLA", "NDX"],
        facts=[_f("return", instrument="TSLA", start="2026-10-21", end="2026-10-22"),
               _f("vol_rank", instrument="TSLA", date="2026-10-22")],
        interpretations=[{"text": "Price cuts to defend volume may continue to weigh on automotive gross "
                                  "margin in coming quarters.", "attributed_to": DESK}],
        analysis="The one-day decline is large relative to TSLA's own recent volatility (see the z-score "
                 "fact). Single-stock moves of this size often reflect a reset in expectations rather than "
                 "new macro information; the index impact was limited.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-us-cpi", "US inflation prints below consensus; Treasury yields fall",
        "September CPI came in a touch cooler than expected in the simulated release, pulling front-end "
        "yields lower and lifting equities.",
        datetime(2026, 10, 16, 13, 5), "macro", SOURCE,
        related_instruments=["US2Y", "US10Y", "TLT", "SPX", "XAU"],
        related_indicators=["US_CPI", "FED_FUNDS"],
        related_events=["us-cpi-2026-10-16", "fomc-2026-10-28"],
        facts=[_f("event", event="us-cpi-2026-10-16"),
               _f("change_bp", instrument="US2Y", start="2026-10-15", end="2026-10-16"),
               _f("change_bp", instrument="US10Y", start="2026-10-15", end="2026-10-16"),
               _f("return", instrument="SPX", start="2026-10-15", end="2026-10-16")],
        interpretations=[{"text": "A softer print strengthens the case for a further Federal Reserve cut at "
                                  "the 28 Oct meeting.", "attributed_to": DESK}],
        analysis="The 2-year yield fell more than the 10-year, i.e. the curve steepened - the typical pattern "
                 "when markets price earlier policy easing. Long-duration assets (TLT) rose as yields fell. "
                 "See the FOMC decision in the economic calendar.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-crypto-liquidations", "Weekend crypto sell-off wipes out leveraged positions",
        "Major cryptocurrencies dropped sharply over the simulated weekend, with smaller tokens falling "
        "more than bitcoin.",
        datetime(2026, 10, 10, 18, 40), "crypto", SOURCE,
        related_instruments=["BTC", "ETH", "SOL", "BNB"],
        facts=[_f("return", instrument="BTC", start="2026-10-09", end="2026-10-10"),
               _f("return", instrument="ETH", start="2026-10-09", end="2026-10-10"),
               _f("return", instrument="SOL", start="2026-10-09", end="2026-10-10"),
               _f("return", instrument="BTC", start="2026-10-10", end="2026-10-23")],
        interpretations=[{"text": "Cascading liquidations of leveraged derivatives positions amplified the "
                                  "move; spot demand was not the main driver.", "attributed_to": DESK}],
        analysis="Higher-beta tokens fell more than BTC, consistent with a broad deleveraging. Crypto trades "
                 "seven days a week, so weekend moves appear in equity comparisons only when markets reopen; "
                 "the comparison workspace aligns calendars and flags this.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-oil-supply", "Oil jumps on supply-disruption concerns",
        "Crude benchmarks rose in the simulated session; energy equities followed.",
        datetime(2026, 10, 15, 20, 10), "commodities", SOURCE,
        related_instruments=["BRENT", "WTI", "XOM"],
        facts=[_f("return", instrument="BRENT", start="2026-10-14", end="2026-10-15"),
               _f("return", instrument="WTI", start="2026-10-14", end="2026-10-15"),
               _f("return", instrument="XOM", start="2026-10-14", end="2026-10-15"),
               _f("return", instrument="BRENT", start="2025-12-31", end="2026-10-23")],
        interpretations=[{"text": "Unless disruption persists, the price spike may fade as spare OPEC+ "
                                  "capacity is brought online.", "attributed_to": DESK}],
        analysis="Despite the jump, Brent's year-to-date figure shows where the move sits in the longer trend. "
                 "Energy-sector equities tend to track crude with a beta below one.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-gold-high", "Gold extends rally to a new high as real yields ease",
        "Spot gold rose to a new trailing-52-week high in the simulated dataset.",
        datetime(2026, 10, 20, 16, 0), "commodities", SOURCE,
        related_instruments=["XAU", "XAG", "US10Y"],
        facts=[_f("return", instrument="XAU", start="2026-10-19", end="2026-10-20"),
               _f("high_52w", instrument="XAU", date="2026-10-20"),
               _f("return", instrument="XAU", start="2025-12-31", end="2026-10-23")],
        interpretations=[{"text": "Official-sector (central-bank) purchases continue to provide a floor "
                                  "under prices.", "attributed_to": DESK}],
        analysis="Gold's year-to-date performance stands out against equities in the cross-asset table. Its "
                 "historical correlation with equities in this dataset is low, which is why it often appears "
                 "in diversification comparisons.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-cnb-cut", "Czech National Bank cuts repo rate by 25 bp",
        "The CNB lowered its key rate in the simulated decision; Czech government bond yields fell and the "
        "koruna weakened slightly.",
        datetime(2026, 9, 24, 13, 0), "rates", SOURCE,
        related_instruments=["CZ10Y", "EURCZK", "PX", "KOMB", "MONET"],
        related_indicators=["CNB_REPO", "CZ_CPI", "CZ_MORTGAGE"],
        related_events=["cnb-2026-09-24", "cnb-2026-11-05"],
        facts=[_f("event", event="cnb-2026-09-24"),
               _f("change_bp", instrument="CZ10Y", start="2026-09-23", end="2026-09-24"),
               _f("return", instrument="EURCZK", start="2026-09-23", end="2026-09-24"),
               _f("indicator", indicator="CZ_CPI")],
        interpretations=[{"text": "With inflation near target, further easing is possible, which would "
                                  "support mortgage demand.", "attributed_to": DESK}],
        analysis="Lower policy rates usually feed through to new-mortgage pricing with a lag; the real-estate "
                 "section models affordability using the latest mortgage-rate observation. Czech bank "
                 "shares can be squeezed by lower net interest margins.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-cez", "ČEZ outperforms the Prague market",
        "The Czech utility rose in the simulated session, ahead of the PX index.",
        datetime(2026, 10, 2, 16, 30), "equities", SOURCE,
        related_instruments=["CEZ", "PX"],
        related_events=["earn-cez-2026-11-11"],
        facts=[_f("return", instrument="CEZ", start="2026-10-01", end="2026-10-02"),
               _f("return", instrument="PX", start="2026-10-01", end="2026-10-02"),
               _f("valuation", instrument="CEZ")],
        interpretations=[{"text": "Investors are watching for clarity on the regulatory treatment of "
                                  "generation profits.", "attributed_to": DESK}],
        analysis="ČEZ is the largest PX constituent, so its moves have an outsized effect on the index. Its "
                 "dividend yield (see the valuation fact) is a key part of its appeal to domestic investors.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-jpm", "JPMorgan gains after results beat estimates",
        "The bank's shares rose after quarterly results in the simulated session.",
        datetime(2026, 10, 13, 20, 0), "equities", SOURCE,
        related_instruments=["JPM", "SPX"],
        facts=[_f("return", instrument="JPM", start="2026-10-12", end="2026-10-13"),
               _f("valuation", instrument="JPM")],
        interpretations=[{"text": "Investment-banking fees are recovering as deal activity picks up.",
                          "attributed_to": DESK}],
        analysis="Bank valuations in this dataset sit well below technology multiples; compare P/E across "
                 "names in the market explorer by sorting the equity list.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-natgas", "US natural gas slides on mild weather outlook",
        "Henry Hub futures fell sharply in the simulated session.",
        datetime(2026, 10, 19, 19, 0), "commodities", SOURCE,
        related_instruments=["NG"],
        facts=[_f("return", instrument="NG", start="2026-10-16", end="2026-10-19"),
               _f("vol_rank", instrument="NG", date="2026-10-19")],
        interpretations=[{"text": "Storage is above its five-year average, limiting upside until heating "
                                  "demand arrives.", "attributed_to": DESK}],
        analysis="Natural gas is among the most volatile instruments in the dataset; large daily moves are "
                 "less unusual for it than for equity indices, which the z-score fact captures.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-prague-yields", "Prague rental yields remain the lowest in Czechia",
        "Illustrative regional data show price growth outpacing rents in the capital.",
        datetime(2026, 10, 14, 9, 0), "real_estate", SOURCE,
        related_instruments=[],
        related_indicators=["CZ_MORTGAGE", "CNB_REPO"],
        facts=[_f("re_metric", region="PHA", metric="gross_yield"),
               _f("re_metric", region="ULK", metric="gross_yield"),
               _f("re_metric", region="PHA", metric="price_change_1y"),
               _f("indicator", indicator="CZ_MORTGAGE")],
        interpretations=[{"text": "With gross yields below mortgage rates, leveraged buy-to-let in Prague "
                                  "depends on continued price appreciation.", "attributed_to": DESK}],
        analysis="When a region's gross rental yield is below the prevailing mortgage rate, rental income alone "
                 "does not cover financing costs for a leveraged buyer. Open the real-estate section to "
                 "compare the yield-minus-mortgage spread across regions.",
        analysis_method=TEMPLATE,
    ),
    NewsRecord(
        "n-fomc-preview", "Preview: markets lean towards a Fed cut next week",
        "Ahead of the 28 Oct FOMC decision, the illustrative consensus expects a 25 bp reduction.",
        datetime(2026, 10, 23, 15, 0), "macro", SOURCE,
        related_instruments=["US2Y", "US10Y", "EURUSD", "XAU", "SPX"],
        related_indicators=["FED_FUNDS", "US_CPI", "US_UNRATE"],
        related_events=["fomc-2026-10-28", "us-gdp-2026-10-29"],
        facts=[_f("indicator", indicator="FED_FUNDS"),
               _f("indicator", indicator="US_UNRATE"),
               _f("change_bp", instrument="US2Y", start="2026-09-23", end="2026-10-23")],
        interpretations=[{"text": "A rising unemployment rate gives the committee room to ease despite "
                                  "inflation above 2%.", "attributed_to": DESK}],
        analysis="The 2-year yield's one-month change shows how much easing is already priced. A hold would "
                 "likely surprise the front end; check related instruments on the event card.",
        analysis_method=TEMPLATE,
    ),
]


def items() -> list[NewsRecord]:
    return ITEMS
