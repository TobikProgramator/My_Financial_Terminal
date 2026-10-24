"""Czech residential real-estate analytics.

Derived metrics (all computed here from stored observations, never stored themselves):

* gross_yield            = rent/m2/month x 12 / price/m2
* price_to_income        = price of a reference 70 m2 flat / annual average gross wage
* mortgage_payment_share = monthly annuity on 80 % LTV, 30 years, at the latest average new-mortgage
                           rate, as a share of the regional average gross monthly wage
* yield_spread           = gross_yield - mortgage rate (negative: rent alone does not cover financing)
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services.market import provenance, sources

REFERENCE_FLAT_M2 = 70
LTV = 0.80
TERM_YEARS = 30


def annuity_payment(principal: float, annual_rate_pct: float, years: int = TERM_YEARS) -> float:
    r = annual_rate_pct / 100 / 12
    n = years * 12
    if r == 0:
        return principal / n
    return principal * r / (1 - (1 + r) ** -n)


def _mortgage_rate_history(session: Session) -> list[m.IndicatorObservation]:
    return list(session.scalars(select(m.IndicatorObservation)
                                .where(m.IndicatorObservation.indicator_id == "CZ_MORTGAGE")
                                .order_by(m.IndicatorObservation.period)))


def _rate_for(period, rates: list[m.IndicatorObservation]) -> float | None:
    """Latest mortgage-rate observation on or before ``period`` (quarter start + 2 months)."""
    best = None
    for o in rates:
        if o.period <= period:
            best = o.value
    return best


def _metrics(obs: m.RealEstateObservation, mortgage_rate: float | None) -> dict:
    gy = obs.rent_per_m2 * 12 / obs.price_per_m2
    flat_price = obs.price_per_m2 * REFERENCE_FLAT_M2
    out = {
        "period": obs.period.isoformat(),
        "price_per_m2": obs.price_per_m2,
        "rent_per_m2": obs.rent_per_m2,
        "avg_gross_wage": obs.avg_gross_wage,
        "gross_yield": round(gy, 5),
        "flat_price": flat_price,
        "price_to_income": round(flat_price / (obs.avg_gross_wage * 12), 2),
        "mortgage_rate": mortgage_rate,
    }
    if mortgage_rate is not None:
        pay = annuity_payment(flat_price * LTV, mortgage_rate)
        out["mortgage_payment"] = round(pay)
        out["mortgage_payment_share"] = round(pay / obs.avg_gross_wage, 4)
        out["yield_spread"] = round(gy - mortgage_rate / 100, 5)
    return out


def _change(rows: list[m.RealEstateObservation], quarters: int, field: str = "price_per_m2") -> float | None:
    if len(rows) <= quarters:
        return None
    a, b = getattr(rows[-1 - quarters], field), getattr(rows[-1], field)
    return round(b / a - 1, 5)


def _region_rows(session: Session) -> dict[str, list[m.RealEstateObservation]]:
    out: dict[str, list[m.RealEstateObservation]] = {}
    for o in session.scalars(select(m.RealEstateObservation).order_by(m.RealEstateObservation.period)):
        out.setdefault(o.region_id, []).append(o)
    return out


def overview(session: Session) -> dict:
    regions = {r.id: r for r in session.scalars(select(m.RealEstateRegion))}
    rows = _region_rows(session)
    rates = _mortgage_rate_history(session)
    srcs = sources(session)
    latest_rate = rates[-1] if rates else None
    out_regions = []
    weights = 0.0
    nat = {"price_per_m2": 0.0, "rent_per_m2": 0.0, "avg_gross_wage": 0.0}
    for rid, rs in rows.items():
        reg = regions[rid]
        last = rs[-1]
        met = _metrics(last, latest_rate.value if latest_rate else None)
        met.update({
            "id": rid, "name": reg.name, "name_local": reg.name_local, "capital_city": reg.capital_city,
            "nuts_code": reg.nuts_code, "population": reg.population, "map_x": reg.map_x, "map_y": reg.map_y,
            "price_change_1y": _change(rs, 4), "price_change_5y": _change(rs, 20),
            "rent_change_1y": _change(rs, 4, "rent_per_m2"),
            "spark": [o.price_per_m2 for o in rs[-20:]],
        })
        out_regions.append(met)
        w = reg.population or 0
        weights += w
        for k in nat:
            nat[k] += getattr(last, k) * w
    out_regions.sort(key=lambda r: -r["price_per_m2"])
    national = None
    if weights:
        nat = {k: v / weights for k, v in nat.items()}
        gy = nat["rent_per_m2"] * 12 / nat["price_per_m2"]
        national = {
            "price_per_m2": round(nat["price_per_m2"], -2), "rent_per_m2": round(nat["rent_per_m2"]),
            "gross_yield": round(gy, 5), "avg_gross_wage": round(nat["avg_gross_wage"], -2),
            "price_to_income": round(nat["price_per_m2"] * REFERENCE_FLAT_M2 / (nat["avg_gross_wage"] * 12), 2),
        }
    first_src = next(iter(regions.values())).source_id if regions else None
    period = out_regions[0]["period"] if out_regions else None
    return {
        "as_of_period": period,
        "national": national,
        "mortgage_rate": {"value": latest_rate.value, "period": latest_rate.period.isoformat(),
                          "indicator_id": "CZ_MORTGAGE"} if latest_rate else None,
        "assumptions": {"reference_flat_m2": REFERENCE_FLAT_M2, "ltv": LTV, "term_years": TERM_YEARS,
                        "wage_basis": "Average gross monthly wage in the region (not household income)."},
        "regions": out_regions,
        "provenance": provenance(srcs.get(first_src), None),
        "metric_status": METRIC_STATUS,
    }


def region_detail(session: Session, region_id: str) -> dict | None:
    reg = session.get(m.RealEstateRegion, region_id.upper())
    if reg is None:
        return None
    rs = _region_rows(session).get(reg.id, [])
    rates = _mortgage_rate_history(session)
    history = []
    for o in rs:
        # use the rate prevailing in the last month of the quarter
        q_end = o.period.replace(month=o.period.month + 2)
        history.append(_metrics(o, _rate_for(q_end, rates)))
    latest = history[-1] if history else None
    return {
        "id": reg.id, "name": reg.name, "name_local": reg.name_local, "capital_city": reg.capital_city,
        "nuts_code": reg.nuts_code, "population": reg.population,
        "latest": latest,
        "price_change_1y": _change(rs, 4), "price_change_5y": _change(rs, 20),
        "rent_change_1y": _change(rs, 4, "rent_per_m2"),
        "history": history,
        "mortgage_rate_history": [{"period": o.period.isoformat(), "value": o.value} for o in rates],
        "provenance": provenance(sources(session).get(reg.source_id), None),
    }


def metric(session: Session, region_id: str, name: str) -> tuple[float | None, str | None]:
    """Single latest metric for fact resolution."""
    d = region_detail(session, region_id)
    if not d or not d["latest"]:
        return None, None
    if name in d:
        return d[name], d["latest"]["period"]
    return d["latest"].get(name), d["latest"]["period"]


# What it would take to make each metric real (shown in the UI and docs/DATA_SOURCES.md).
METRIC_STATUS = [
    {"metric": "Asking price per m2", "status": "illustrative",
     "real_source": "ČSÚ offer-price statistics for flats; listing-portal data (licence required); "
                    "Deloitte Property Index (published annually)."},
    {"metric": "Transaction price per m2", "status": "not modelled",
     "real_source": "ČSÚ realised-price index (from Czech tax authority data); Cadastre (ČÚZK) price map."},
    {"metric": "Rent per m2", "status": "illustrative",
     "real_source": "Deloitte Rent Index; ČSÚ rent component of CPI (index only, no levels)."},
    {"metric": "Gross rental yield", "status": "derived (illustrative inputs)",
     "real_source": "Derived from the two series above once real data is connected."},
    {"metric": "Average new mortgage rate", "status": "illustrative",
     "real_source": "CNB ARAD statistics on new loans for house purchase; Fincentrum Hypoindex."},
    {"metric": "Average gross wage", "status": "illustrative",
     "real_source": "ČSÚ regional average wage statistics (quarterly)."},
]
