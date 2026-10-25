"""Czech residential real-estate analytics, from stored ``re_series`` (official statistics).

Stored series (see ``models.ReSeries``): annual flat and house prices per m2, a quarterly flat price
index, annual average gross wages, and a national house price index. Derived here, never stored:

* price changes      = annual price vs. the previous year; index vs. 4 and 20 quarters earlier
* price_to_income    = price of a reference 70 m2 flat / annual average gross wage, **same year** only

There is no official regional rent statistic, so rents, rental yields and mortgage metrics are not
computed (``GAPS`` says what would be needed).
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.services.market import provenance, sources

REFERENCE_FLAT_M2 = 70
Series = list[tuple[date, float]]


def _load(session: Session) -> tuple[dict[tuple[str, str], Series], dict[tuple[str, str], str]]:
    data: dict[tuple[str, str], Series] = {}
    src: dict[tuple[str, str], str] = {}
    for r in session.scalars(select(m.ReSeries).order_by(m.ReSeries.period)):
        data.setdefault((r.region_id, r.metric), []).append((r.period, r.value))
        src[(r.region_id, r.metric)] = r.source_id
    return data, src


def _shift(period: date, months: int) -> date:
    k = period.year * 12 + period.month - 1 - months
    return date(k // 12, k % 12 + 1, 1)


def _change(s: Series, months: int) -> float | None:
    """Latest value vs. the value exactly ``months`` earlier; None when that period is missing."""
    if not s:
        return None
    last_p, last_v = s[-1]
    prev = dict(s).get(_shift(last_p, months))
    return round(last_v / prev - 1, 5) if prev else None


def _pti(prices: Series, wages: Series) -> Series:
    w = dict(wages)
    return [(p, round(v * REFERENCE_FLAT_M2 / (w[p] * 12), 2)) for p, v in prices if w.get(p)]


def _iso(p: date | None) -> str | None:
    return p.isoformat() if p else None


def _metrics(data: dict[tuple[str, str], Series], rid: str) -> dict:
    flat, house = data.get((rid, "flat_price_m2"), []), data.get((rid, "house_price_m2"), [])
    index, wage = data.get((rid, "flat_index"), []), data.get((rid, "wage"), [])
    pti = _pti(flat, wage)
    return {
        "flat_price_m2": flat[-1][1] if flat else None,
        "flat_price_change_1y": _change(flat, 12),
        "house_price_m2": house[-1][1] if house else None,
        "house_price_change_1y": _change(house, 12),
        "price_year": flat[-1][0].year if flat else None,
        "flat_index": index[-1][1] if index else None,
        "flat_index_period": _iso(index[-1][0]) if index else None,
        "flat_index_change_1y": _change(index, 12),
        "flat_index_change_5y": _change(index, 60),
        "wage": wage[-1][1] if wage else None,
        "wage_year": wage[-1][0].year if wage else None,
        "price_to_income": pti[-1][1] if pti else None,
        "price_to_income_year": pti[-1][0].year if pti else None,
    }


def _prov(session: Session, data: dict, src: dict, key: tuple[str, str], frequency: str | None = None) -> dict | None:
    if key not in src:
        return None
    return provenance(sources(session).get(src[key]), data[key][-1][0], frequency=frequency)


def overview(session: Session) -> dict:
    regions = list(session.scalars(select(m.RealEstateRegion)))
    data, src = _load(session)
    rows = []
    for reg in regions:
        if not any(k[0] == reg.id for k in data):
            continue
        row = _metrics(data, reg.id)
        row.update({"id": reg.id, "name": reg.name, "name_local": reg.name_local, "capital_city": reg.capital_city,
                    "nuts_code": reg.nuts_code, "population": reg.population, "map_x": reg.map_x, "map_y": reg.map_y,
                    "spark": [v for _, v in data.get((reg.id, "flat_index"), [])[-20:]]})
        rows.append(row)
    rows.sort(key=lambda r: -(r["flat_price_m2"] or 0))
    hpi = data.get(("CZ", "hpi"), [])
    national = _metrics(data, "CZ") if any(k[0] == "CZ" and k[1] != "hpi" for k in data) else None
    return {
        "national": national,
        "hpi": {"value": hpi[-1][1], "period": _iso(hpi[-1][0]), "change_1y": _change(hpi, 12),
                "change_5y": _change(hpi, 60), "history": [{"period": _iso(p), "value": v} for p, v in hpi],
                "provenance": _prov(session, data, src, ("CZ", "hpi"), "Q")} if hpi else None,
        "assumptions": {"reference_flat_m2": REFERENCE_FLAT_M2,
                        "wage_basis": "Average gross monthly wage in the region, same year (not household income)."},
        "regions": rows,
        "provenance": _prov(session, data, src, ("CZ", "flat_index"))
        or _prov(session, data, src, ("PHA", "flat_index")),
        "hpi_comparison": _hpi_comparison(session, data, src),
        "mortgage_rate": _mortgage(session),
        "gaps": GAPS,
    }


HPI_NAMES = {"CZ": "Czechia", "SK": "Slovakia", "PL": "Poland", "AT": "Austria", "DE": "Germany", "HU": "Hungary",
             "EU27": "European Union (27)"}


def _hpi_comparison(session: Session, data: dict, src: dict) -> list[dict]:
    out = []
    for geo, name in HPI_NAMES.items():
        s = data.get((geo, "hpi"), [])
        if s:
            out.append({"geo": geo, "name": name, "value": s[-1][1], "period": _iso(s[-1][0]),
                        "change_1y": _change(s, 12), "change_5y": _change(s, 60),
                        "history": [{"period": _iso(p), "value": v} for p, v in s],
                        "provenance": _prov(session, data, src, (geo, "hpi"), "Q")})
    return out


def _mortgage(session: Session) -> dict | None:
    """Official average rate on new Czech house-purchase loans (CNB statistics via the ECB), if ingested."""
    ind = session.get(m.Indicator, "CZ_MORTGAGE")
    io = m.IndicatorObservation
    obs = list(session.scalars(select(io).where(io.indicator_id == "CZ_MORTGAGE").order_by(io.period)))
    if ind is None or not obs:
        return None
    src = sources(session).get(obs[-1].source_id)
    return {"value": obs[-1].value, "period": _iso(obs[-1].period), "name": ind.name, "description": ind.description,
            "history": [{"period": _iso(o.period), "value": o.value} for o in obs],
            "provenance": provenance(src, obs[-1].period, frequency="M")}


def region_detail(session: Session, region_id: str) -> dict | None:
    reg = session.get(m.RealEstateRegion, region_id.upper())
    if reg is None:
        return None
    data, src = _load(session)

    def hist(rid: str, metric: str) -> list[dict]:
        return [{"period": _iso(p), "value": v} for p, v in data.get((rid, metric), [])]

    pti = _pti(data.get((reg.id, "flat_price_m2"), []), data.get((reg.id, "wage"), []))
    return {
        "id": reg.id, "name": reg.name, "name_local": reg.name_local, "capital_city": reg.capital_city,
        "nuts_code": reg.nuts_code, "population": reg.population,
        "latest": _metrics(data, reg.id),
        "flat_price_history": hist(reg.id, "flat_price_m2"),
        "house_price_history": hist(reg.id, "house_price_m2"),
        "index_history": hist(reg.id, "flat_index"),
        "national_index_history": hist("CZ", "flat_index"),
        "wage_history": hist(reg.id, "wage"),
        "price_to_income_history": [{"period": _iso(p), "value": v} for p, v in pti],
        "provenance": _prov(session, data, src, (reg.id, "flat_index")),
    }


def metric(session: Session, region_id: str, name: str) -> tuple[float | None, str | None]:
    """Single latest metric for fact resolution, with the period it refers to."""
    d = region_detail(session, region_id)
    if not d:
        return None, None
    latest = d["latest"]
    period = latest["flat_index_period"] if name.startswith("flat_index") else \
        f"{latest['price_to_income_year']}-01-01" if name == "price_to_income" and latest["price_to_income_year"] else \
        f"{latest['price_year']}-01-01" if latest["price_year"] else None
    return latest.get(name), period


# What is not covered, and what it would take (shown in the UI and docs/DATA_SOURCES.md).
GAPS = [
    {"metric": "Official rent per m² by region", "real_source": "No official regional series (ČSÚ publishes only a "
     "national rent index inside the CPI). Asking rents from listings are in Rental analysis, labelled as such."},
    {"metric": "Official rental yield", "real_source": "Needs official rents. The Rental analysis yield is an estimate "
     "from asking prices."},
    {"metric": "History of asking prices by area", "real_source": "Realitní pes keeps listing history only on its "
     "paid plans (3-6 months); this application does not build its own from repeated snapshots."},
]
