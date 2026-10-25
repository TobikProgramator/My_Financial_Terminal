"""SEC EDGAR XBRL "company facts" API: fundamentals of US-listed companies from their own filings.

``https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json``. Public, no key. The SEC asks automated
clients to identify themselves in the User-Agent and to stay under 10 requests per second. Values are
exactly what the companies reported in their 10-K and 10-Q filings.

Trailing-twelve-month figures are built the standard way: the last fiscal year, plus the current
year-to-date, minus the same year-to-date a year earlier. This works for any fiscal calendar (NVIDIA's
year ends in January, Microsoft's in June, Apple's in September). EPS built this way is an
approximation, because share counts change during the year. Shares outstanding are the latest cover-page
figure, summed across share classes (Alphabet), so market cap = class-A price × all shares.
Fundamentals are attached only to instruments whose price is real; a ratio never mixes sources.
"""

from __future__ import annotations

from datetime import date, timedelta

import httpx

from app.providers.base import HttpProvider, ProviderBundle, ProviderError, SourceInfo

URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"

SEC_SOURCE = SourceInfo(
    id="sec",
    name="SEC EDGAR - company filings (XBRL)",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url="https://www.sec.gov/edgar/sec-api-documentation",
    license_note="US SEC EDGAR, public data. Figures as reported in 10-K/10-Q filings; trailing-twelve-month "
                 "values are computed from them.",
)

CIK = {"AAPL": 320193, "MSFT": 789019, "NVDA": 1045810, "AMZN": 1018724, "GOOGL": 1652044, "TSLA": 1318605,
       "JPM": 19617, "XOM": 34088}
REVENUE_TAGS = ("Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet")
DIVIDEND_TAGS = ("CommonStockDividendsPerShareDeclared", "CommonStockDividendsPerShareCashPaid")
SLACK = timedelta(days=10)


def _durations(units: list[dict]) -> list[tuple[date, date, float, str]]:
    """Duration facts as (start, end, value, filed), keeping the latest filing for each period."""
    best: dict[tuple[date, date], tuple[float, str]] = {}
    for f in units:
        if "start" not in f or f.get("val") is None:
            continue
        key = (date.fromisoformat(f["start"]), date.fromisoformat(f["end"]))
        if key not in best or f.get("filed", "") >= best[key][1]:
            best[key] = (float(f["val"]), f.get("filed", ""))
    return sorted((s, e, v, filed) for (s, e), (v, filed) in best.items())


def ttm(units: list[dict]) -> tuple[float, date] | None:
    """Trailing twelve months: last fiscal year + current YTD − prior-year YTD. Returns (value, period end)."""
    facts = _durations(units)
    annual = [f for f in facts if 350 <= (f[1] - f[0]).days <= 380]
    if not annual:
        return None
    a_start, a_end, a_val, _ = max(annual, key=lambda f: f[1])
    ytd = [f for f in facts if abs((f[0] - (a_end + timedelta(days=1))).days) <= SLACK.days and f[1] > a_end
           and (f[1] - f[0]).days < 350]
    if not ytd:
        return a_val, a_end
    y_start, y_end, y_val, _ = max(ytd, key=lambda f: f[1])
    span = (y_end - y_start).days
    prior = [f for f in facts if abs((f[0] - a_start).days) <= SLACK.days and abs((f[1] - f[0]).days - span) <= 10]
    if not prior:
        return a_val, a_end  # cannot roll forward safely: fall back to the last full fiscal year
    return a_val + y_val - max(prior, key=lambda f: f[1])[2], y_end


def latest_quarter_growth(units: list[dict]) -> float | None:
    quarters = [f for f in _durations(units) if 80 <= (f[1] - f[0]).days <= 100]
    if not quarters:
        return None
    s, e, v, _ = max(quarters, key=lambda f: f[1])
    prev = [f for f in quarters if abs((e - f[1]).days - 364) <= 10]
    if not prev or prev[-1][2] == 0:
        return None
    return v / prev[-1][2] - 1


def shares_outstanding(dei: dict, gaap: dict | None = None) -> tuple[float, date] | None:
    """Cover-page shares outstanding (dei); if a filer does not tag it (Alphabet), the balance-sheet
    ``CommonStockSharesOutstanding``. Several share classes reported on the same date are totalled."""
    units = dei.get("EntityCommonStockSharesOutstanding", {}).get("units", {}).get("shares", [])
    if not units and gaap:
        units = [f for f in gaap.get("CommonStockSharesOutstanding", {}).get("units", {}).get("shares", [])
                 if "start" not in f]
    if not units:
        return None
    last_end = max(f["end"] for f in units)
    # several share classes report on the same date: total them
    latest_filed = max(f.get("filed", "") for f in units if f["end"] == last_end)
    total = sum(float(f["val"]) for f in units if f["end"] == last_end and f.get("filed", "") == latest_filed)
    return total, date.fromisoformat(last_end)


def parse_company_facts(payload: dict) -> dict:
    try:
        gaap, dei = payload["facts"]["us-gaap"], payload["facts"].get("dei", {})
    except (KeyError, TypeError) as exc:
        raise ProviderError(f"SEC: malformed company facts ({exc})") from exc

    def units(tag: str, unit: str = "USD") -> list[dict]:
        return gaap.get(tag, {}).get("units", {}).get(unit, [])

    # revenue: the tag with the most recent reported period
    rev_tag = max((t for t in REVENUE_TAGS if units(t)), key=lambda t: max(f["end"] for f in units(t)), default=None)
    eps = ttm(units("EarningsPerShareDiluted", "USD/shares"))
    rev = ttm(units(rev_tag)) if rev_tag else None
    ni = ttm(units("NetIncomeLoss"))
    dps = next((x for t in DIVIDEND_TAGS if (x := ttm(units(t, "USD/shares")))), None)
    shares = shares_outstanding(dei, gaap)
    if eps is None and rev is None:
        raise ProviderError(f"SEC: no EPS or revenue for {payload.get('entityName')}")
    out = {
        "eps_ttm": round(eps[0], 4) if eps else None,
        "shares_out_bn": round(shares[0] / 1e9, 6) if shares else None,
        # a missing dividend tag is "unknown", never zero: it can mean no dividend or a different tag
        "dps": round(dps[0], 4) if dps else None,
        "revenue_ttm_bn": round(rev[0] / 1e9, 6) if rev else None,
        "net_margin": round(ni[0] / rev[0], 4) if ni and rev and rev[0] else None,
        "revenue_growth": round(g, 4) if rev_tag and (g := latest_quarter_growth(units(rev_tag))) is not None else None,
        "fundamentals_source": "SEC EDGAR filings (10-K/10-Q)",
        "fundamentals_as_of": max((x[1] for x in (eps, rev) if x), default=None),
    }
    if out["fundamentals_as_of"]:
        out["fundamentals_as_of"] = out["fundamentals_as_of"].isoformat()
    return {k: v for k, v in out.items() if v is not None}


class SECFundamentalsProvider(HttpProvider):
    source = SEC_SOURCE
    min_interval_seconds = 0.25  # SEC fair access: < 10 requests/second
    user_agent = "TS Financial Intelligence research app (ts-financial-intelligence/0.2)"

    def __init__(self, real_price_ids: set[str], timeout: float = 30.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.ids = [i for i in CIK if i in real_price_ids]

    covers_instruments: tuple[str, ...] = ()  # supplies profile data, not series

    def fetch(self) -> ProviderBundle:
        bundle = ProviderBundle()
        failed = []
        for iid in self.ids:
            try:
                prof = parse_company_facts(self.get(URL.format(cik=CIK[iid])).json())
            except (ProviderError, ValueError) as exc:
                failed.append(f"{iid}: {exc}")
                continue
            bundle.profile_updates[iid] = prof
            bundle.profile_removals[iid] = ["shares_out_bn", "eps_ttm", "dps", "revenue_ttm_bn", "revenue_growth",
                                            "net_margin", "next_earnings", "employees", "hq", "fundamentals_source",
                                            "fundamentals_as_of"]
        if not bundle.profile_updates:
            if not self.ids:
                bundle.notes.append("no instruments with real prices to attach fundamentals to")
                return bundle
            raise ProviderError("; ".join(failed) or "SEC returned nothing")
        bundle.notes += failed
        return bundle
