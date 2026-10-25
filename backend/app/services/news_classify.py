"""Deterministic news classification: topics, regions, related instruments and indicators, source tier.

Rules only (keyword patterns over the headline and the provider's excerpt, plus the provider's own labels), so
every label can be explained and the feed never depends on an external AI service. ``Classifier`` is the
interface; an AI classifier could be added beside ``RuleClassifier`` and merged in, never as a hard dependency.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m

TOPICS: dict[str, str] = {
    "global_markets": "Global markets",
    "equities_earnings": "Equities and earnings",
    "ai_tech": "AI and technology",
    "central_banks": "Central banks and rates",
    "inflation_data": "Inflation and economic data",
    "geopolitics_trade": "Geopolitics and trade",
    "commodities_energy": "Commodities and energy",
    "fx": "Foreign exchange",
    "crypto": "Cryptocurrency",
    "czechia_ce": "Czechia and Central Europe",
    "real_estate": "Real estate and housing",
    "regulation": "Regulation and financial stability",
}
REGIONS = {
    "US": "United States",
    "EU": "Euro area / EU",
    "CZ": "Czechia",
    "CE": "Central Europe",
    "UK": "United Kingdom",
    "ASIA": "Asia",
    "GLOBAL": "Global",
}


def _rx(*words: str) -> re.Pattern:
    return re.compile(r"\b(" + "|".join(words) + r")\b", re.I)


TOPIC_RULES: dict[str, re.Pattern] = {
    "global_markets": _rx(
        r"stocks?",
        r"wall street",
        r"s&p 500",
        r"nasdaq",
        r"dow jones",
        r"markets?",
        r"bond yields?",
        r"treasur(y|ies)",
        r"sell-?off",
        r"rall(y|ies)",
        r"investors?",
        r"equities",
    ),
    "equities_earnings": _rx(
        r"earnings",
        r"quarterly results?",
        r"revenue",
        r"profit",
        r"guidance",
        r"eps",
        r"dividend",
        r"buyback",
        r"ipo",
        r"shares? (rose|fell|jumped|slumped|surged)",
        r"acquisition",
        r"acquire[sd]?",
        r"merger",
        r"takeover",
    ),
    "ai_tech": _rx(
        r"ai",
        r"artificial intelligence",
        r"chips?",
        r"semiconductors?",
        r"nvidia",
        r"gpu",
        r"data cent(er|re)s?",
        r"openai",
        r"anthropic",
        r"cloud",
        r"software",
        r"tech(nology)? stocks?",
        r"llm",
        r"machine learning",
    ),
    "central_banks": _rx(
        r"central bank",
        r"fed",
        r"federal reserve",
        r"fomc",
        r"ecb",
        r"cnb",
        r"rate (cut|hike|decision)s?",
        r"interest rates?",
        r"monetary policy",
        r"policy rate",
        r"repo rate",
        r"powell",
        r"lagarde",
        r"basis points?",
        r"bank board",
    ),
    "inflation_data": _rx(
        r"inflation",
        r"cpi",
        r"hicp",
        r"consumer prices?",
        r"producer prices?",
        r"gdp",
        r"unemployment",
        r"payrolls?",
        r"jobs report",
        r"retail sales",
        r"industrial production",
        r"pmi",
        r"recession",
        r"wages?",
        r"economic (growth|data)",
        r"deficit",
        r"public debt",
    ),
    "geopolitics_trade": _rx(
        r"tariffs?",
        r"sanctions?",
        r"trade (war|deal|talks|agreement)",
        r"exports?",
        r"imports?",
        r"war",
        r"conflict",
        r"geopolitic\w*",
        r"election",
        r"ukraine",
        r"russia",
        r"china",
        r"middle east",
        r"nato",
        r"embargo",
    ),
    "commodities_energy": _rx(
        r"oil",
        r"crude",
        r"brent",
        r"wti",
        r"opec\+?",
        r"natural gas",
        r"lng",
        r"gold",
        r"silver",
        r"copper",
        r"commodit(y|ies)",
        r"energy prices?",
        r"electricity",
        r"power prices?",
        r"wheat",
    ),
    "fx": _rx(
        r"currenc(y|ies)",
        r"forex",
        r"fx",
        r"dollar",
        r"euro",
        r"koruna",
        r"czk",
        r"yen",
        r"exchange rates?",
        r"sterling",
        r"franc",
    ),
    "crypto": _rx(r"bitcoin", r"btc", r"ether(eum)?", r"crypto\w*", r"stablecoins?", r"blockchain", r"solana", r"mica"),
    "czechia_ce": _rx(
        r"czech\w*",
        r"czechia",
        r"prague",
        r"cnb",
        r"koruna",
        r"czk",
        r"čez",
        r"cez",
        r"komerční",
        r"moneta",
        r"poland",
        r"polish",
        r"hungar\w*",
        r"slovak\w*",
        r"central europe\w*",
        r"cee",
    ),
    "real_estate": _rx(
        r"housing",
        r"house prices?",
        r"home prices?",
        r"mortgages?",
        r"real estate",
        r"property",
        r"rents?",
        r"homebuilders?",
        r"construction",
    ),
    "regulation": _rx(
        r"regulat\w*",
        r"supervis\w*",
        r"sec",
        r"esma",
        r"enforcement",
        r"fine[ds]?",
        r"compliance",
        r"financial stability",
        r"capital requirements?",
        r"basel",
        r"lawsuit",
        r"antitrust",
        r"probe",
        r"settle(ment|s|d)",
        r"charges?",
        r"mica",
    ),
}
HINT_TOPICS = {
    "central_banks": "central_banks",
    "economic_data": "inflation_data",
    "czechia": "czechia_ce",
    "regulation": "regulation",
    "fx": "fx",
    "crypto": "crypto",
    "equities": "equities_earnings",
    "Monetary Policy": "central_banks",
    "Enforcement Actions": "regulation",
}
REGION_RULES: dict[str, re.Pattern] = {
    "US": _rx(
        r"u\.?s\.?",
        r"united states",
        r"america\w*",
        r"fed",
        r"federal reserve",
        r"wall street",
        r"treasur(y|ies)",
        r"washington",
        r"sec",
    ),
    "EU": _rx(
        r"ecb",
        r"euro ?(area|zone)",
        r"european",
        r"eu",
        r"brussels",
        r"germany",
        r"german",
        r"france",
        r"french",
        r"italy",
        r"spain",
        r"esma",
    ),
    "CZ": _rx(r"czech\w*", r"czechia", r"prague", r"cnb", r"koruna", r"czk", r"čez", r"cez"),
    "CE": _rx(r"poland", r"polish", r"hungar\w*", r"slovak\w*", r"central europe\w*", r"cee"),
    "UK": _rx(r"uk", r"britain", r"british", r"bank of england", r"boe", r"london"),
    "ASIA": _rx(r"china", r"chinese", r"japan\w*", r"boj", r"india", r"korea\w*", r"taiwan\w*", r"hong kong"),
}
IMPORTANT = _rx(
    r"rate decision",
    r"raises? (interest )?rates?",
    r"cuts? (interest )?rates?",
    r"hikes?",
    r"holds? rates?",
    r"inflation",
    r"recession",
    r"default\w*",
    r"bankrupt\w*",
    r"insolven\w*",
    r"acquire[sd]?",
    r"merger",
    r"profit warning",
    r"guidance",
    r"sanctions?",
    r"tariffs?",
    r"emergency",
    r"downgrade[sd]?",
    r"upgrade[sd]?",
    r"record (high|low)",
    r"crash\w*",
    r"plunge[sd]?",
    r"surge[sd]?",
)
TOPIC_IMPORTANCE = {
    "central_banks": 1.0,
    "inflation_data": 0.9,
    "geopolitics_trade": 0.8,
    "equities_earnings": 0.7,
    "commodities_energy": 0.7,
    "regulation": 0.6,
    "fx": 0.6,
    "global_markets": 0.6,
    "ai_tech": 0.6,
    "czechia_ce": 0.6,
    "real_estate": 0.5,
    "crypto": 0.5,
}

# Publisher tiers: a ranking input, not a verdict on truth. "aggregator" = republishes others' copy.
ESTABLISHED = {
    "reuters",
    "bloomberg",
    "cnbc",
    "the wall street journal",
    "wsj",
    "financial times",
    "ft",
    "marketwatch",
    "associated press",
    "ap",
    "barron's",
    "the economist",
    "nikkei",
    "bbc",
    "cnn business",
    "cnn",
    "fortune",
    "forbes",
    "business insider",
    "axios",
    "the new york times",
    "politico",
    "dow jones",
}
SPECIALIST = {
    "seekingalpha",
    "seeking alpha",
    "benzinga",
    "investing.com",
    "zacks",
    "motley fool",
    "the motley fool",
    "tipranks",
    "coindesk",
    "the block",
    "decrypt",
    "cointelegraph",
    "techcrunch",
    "the verge",
    "oilprice.com",
    "fxstreet",
    "kitco",
}
AGGREGATORS = {"yahoo", "yahoo finance", "msn", "finnhub", "google news"}
TIER_WEIGHT = {"primary": 1.0, "established": 0.8, "specialist": 0.6, "aggregator": 0.45, "unrated": 0.4}

INDICATORS_BY = {
    ("inflation_data", "US"): ["US_CPI"],
    ("inflation_data", "EU"): ["EA_HICP"],
    ("inflation_data", "CZ"): ["CZ_CPI", "CZ_HICP"],
    ("central_banks", "US"): ["FED_FUNDS"],
    ("central_banks", "EU"): ["ECB_DFR"],
    ("central_banks", "CZ"): ["CNB_REPO"],
    ("real_estate", "CZ"): ["CZ_MORTGAGE"],
}
GDP_RX, JOBS_RX = _rx(r"gdp", r"economic growth"), _rx(r"unemployment", r"jobless", r"payrolls?", r"jobs report")


def tier_for(publisher: str, given: str | None = None) -> str:
    if given:
        return given
    p = publisher.strip().lower()
    if p in ESTABLISHED:
        return "established"
    if p in SPECIALIST:
        return "specialist"
    if p in AGGREGATORS:
        return "aggregator"
    return "unrated"


@dataclass
class Classification:
    topics: list[str] = field(default_factory=list)
    regions: list[str] = field(default_factory=list)
    instruments: list[str] = field(default_factory=list)
    indicators: list[str] = field(default_factory=list)
    tier: str = "unrated"
    importance: float = 0.0


class Classifier:
    def classify(
        self,
        headline: str,
        summary: str,
        *,
        hints: list[str],
        regions: list[str],
        companies: list[str],
        publisher: str,
        tier: str | None,
    ) -> Classification:
        raise NotImplementedError


class RuleClassifier(Classifier):
    def __init__(self, aliases: dict[str, list[str]] | None = None, tickers: dict[str, str] | None = None):
        # instrument id -> list of name patterns; provider ticker -> instrument id
        self.aliases = {k: _rx(*[re.escape(a) for a in v]) for k, v in (aliases or {}).items() if v}
        self.tickers = tickers or {}

    @classmethod
    def from_db(cls, session: Session) -> RuleClassifier:
        aliases: dict[str, list[str]] = {}
        tickers: dict[str, str] = {}
        for inst in session.scalars(select(m.Instrument)):
            tickers[inst.symbol.upper()] = inst.id
            tickers[inst.id.upper()] = inst.id
            words = list(EXTRA_ALIASES.get(inst.id, []))
            if inst.asset_class in ("equity", "etf", "crypto", "commodity", "index"):
                words.append(
                    inst.name.split(" (")[0].replace(" Inc.", "").replace(" Corp.", "").replace(", a.s.", "").strip()
                )
            words = [w for w in words if len(w) >= 3]
            if words:
                aliases[inst.id] = words
        return cls(aliases, tickers)

    def classify(
        self,
        headline: str,
        summary: str,
        *,
        hints: list[str],
        regions: list[str],
        companies: list[str],
        publisher: str,
        tier: str | None,
    ) -> Classification:
        text = f"{headline}. {summary}"
        topics = [HINT_TOPICS[h] for h in hints if h in HINT_TOPICS]
        topics += [t for t, rx in TOPIC_RULES.items() if rx.search(text)]
        regs = [r for r in regions if r and r != "GLOBAL"] + [r for r, rx in REGION_RULES.items() if rx.search(text)]
        if "CZ" in regs and "czechia_ce" not in topics:
            topics.append("czechia_ce")
        insts = [self.tickers[c] for c in companies if c in self.tickers]
        insts += [i for i, rx in self.aliases.items() if rx.search(headline) or rx.search(summary[:300])]
        indicators = []
        for t in topics:
            for r in regs:
                indicators += INDICATORS_BY.get((t, r), [])
        if GDP_RX.search(text):
            indicators += {"US": ["US_GDP"], "EU": ["EA_GDP"], "CZ": ["CZ_GDP"]}.get(next(iter(regs), ""), [])
        if JOBS_RX.search(text):
            indicators += {"US": ["US_UNRATE", "US_NFP"], "CZ": ["CZ_UNRATE"]}.get(next(iter(regs), ""), [])
        # a provider's catch-all category ("general" news) is not evidence of a market topic: unclassified stays so
        topics = list(dict.fromkeys(topics))
        imp = max((TOPIC_IMPORTANCE.get(t, 0.4) for t in topics), default=0.3)
        if IMPORTANT.search(headline):
            imp = min(1.0, imp + 0.2)
        return Classification(
            topics=topics,
            regions=list(dict.fromkeys(regs)) or ["GLOBAL"],
            instruments=list(dict.fromkeys(insts)),
            indicators=list(dict.fromkeys(indicators)),
            tier=tier_for(publisher, tier),
            importance=round(imp, 3),
        )


EXTRA_ALIASES = {
    "NVDA": ["Nvidia"],
    "AAPL": ["Apple"],
    "MSFT": ["Microsoft"],
    "GOOGL": ["Alphabet", "Google"],
    "AMZN": ["Amazon"],
    "TSLA": ["Tesla"],
    "JPM": ["JPMorgan"],
    "XOM": ["Exxon"],
    "CEZ": ["ČEZ", "CEZ"],
    "KOMB": ["Komerční banka"],
    "ERBAG": ["Erste"],
    "MONET": ["Moneta"],
    "BRENT": ["Brent"],
    "WTI": ["WTI"],
    "NG": ["natural gas", "Henry Hub"],
    "BTC": ["bitcoin"],
    "ETH": ["ether", "ethereum"],
    "SOL": ["solana"],
    "SPX": ["S&P 500"],
    "NDX": ["Nasdaq-100", "Nasdaq 100"],
    "DJI": ["Dow Jones", "the Dow"],
    "DAX": ["DAX"],
    "SX5E": ["Euro Stoxx 50"],
    "N225": ["Nikkei"],
    "EURCZK": ["koruna"],
    "EURUSD": ["euro-dollar", "EUR/USD"],
    "USDJPY": ["yen"],
}
