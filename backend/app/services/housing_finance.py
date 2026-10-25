"""Housing finance (ČNB ARAD new housing loans): stored series plus figures derived from them.

Derived here and labelled as such (ARAD's rules: state any changes made to the data):

* month-on-month and year-on-year change: only against the exact earlier month, never across a gap or from 0
* 3-month average and 12-month total: only over consecutive months that are all present
* composition: each business type's share of all new business, only when the components add up to the total
* comparison with property prices: quarterly totals of new lending and quarterly price indices, each rebased to
  100 in the first quarter all of them cover; a normalised view of co-movement, not evidence of cause

Nothing here estimates a missing month, and ARAD publishes no loan counts, so no average loan size is computed.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.providers.arad import ARAD_SOURCE, SERIES, WEB, SeriesSpec, _unit_label
from app.services.market import provenance, sources

Series = list[tuple[date, float]]
CONSISTENCY_TOLERANCE = 0.01  # components within 1% of the total


def _shift(p: date, months: int) -> date:
    k = p.year * 12 + p.month - 1 - months
    return date(k // 12, k % 12 + 1, 1)


def _iso(d) -> str | None:
    return d.isoformat() if d else None


def change(s: Series, months: int) -> list[dict]:
    """Relative change against the value exactly ``months`` earlier; None when it is missing or zero."""
    by = dict(s)
    out = []
    for p, v in s:
        prev = by.get(_shift(p, months))
        out.append({"period": _iso(p), "value": round(v / prev - 1, 5) if prev not in (None, 0) else None})
    return out


def rolling(s: Series, n: int, how: str = "mean") -> list[dict]:
    """Average or total of the last ``n`` months, only where all ``n`` consecutive months are present."""
    by = dict(s)
    out = []
    for p, _ in s:
        window = [by.get(_shift(p, k)) for k in range(n)]
        if any(w is None for w in window):
            out.append({"period": _iso(p), "value": None})
            continue
        total = sum(window)  # type: ignore[arg-type]
        out.append({"period": _iso(p), "value": round(total / n if how == "mean" else total, 2)})
    return out


def _latest(points: list[dict]) -> float | None:
    return points[-1]["value"] if points else None


def quarterly_totals(s: Series) -> Series:
    """Sum of the three months of each calendar quarter; quarters with a missing month are left out."""
    by = dict(s)
    out = []
    for p, _ in s:
        if p.month in (1, 4, 7, 10):
            months = [by.get(_shift(p, -k)) for k in range(3)]
            if all(x is not None for x in months):
                out.append((p, sum(months)))  # type: ignore[arg-type]
    return out


def rebase(s: Series, base: date) -> list[dict]:
    by = dict(s)
    b = by.get(base)
    if not b:
        return []
    return [{"period": _iso(p), "value": round(v / b * 100, 2)} for p, v in s if p >= base]


def _observations(session: Session, iid: str) -> Series:
    return [(o.period, o.value) for o in session.scalars(
        select(m.IndicatorObservation).where(m.IndicatorObservation.indicator_id == iid)
        .order_by(m.IndicatorObservation.period))]


def _series_payload(session: Session, spec: SeriesSpec, meta: m.SeriesMetadata | None, ind: m.Indicator | None,
                    srcs: dict) -> dict:
    s = _observations(session, spec.id)
    out = {
        "id": spec.id, "arad_id": spec.arad_id, "kind": spec.kind, "business": spec.business, "name": spec.name,
        "definition": spec.definition, "official_name": meta.official_name if meta else None,
        "unit": ind.unit if ind else ("%" if spec.kind == "rate" else None),
        "unit_published": _unit_label(meta.unit, meta.unit_multiplier) if meta and meta.unit else None,
        "frequency": "Monthly", "status": meta.status if meta else ("ok" if s else "pending"),
        "notes": meta.notes if meta else None,
        "update_date": meta.update_date.isoformat() if meta and meta.update_date else None,
        "data_from": _iso(meta.data_from) if meta else None, "data_to": _iso(meta.data_to) if meta else None,
        "retrieved_at": meta.checked_at.isoformat() if meta and meta.checked_at else None,
        "history": [{"period": _iso(p), "value": v} for p, v in s],
        "latest": {"period": _iso(s[-1][0]), "value": s[-1][1]} if s else None,
        "provenance": provenance(srcs.get(ARAD_SOURCE.id), s[-1][0] if s else None, frequency="M") if s else None,
    }
    if spec.kind == "volume":
        mom, yoy = change(s, 1), change(s, 12)
        avg3, sum12 = rolling(s, 3), rolling(s, 12, "sum")
        sum12_series = [(date.fromisoformat(x["period"]), x["value"]) for x in sum12 if x["value"] is not None]
        out["derived"] = {
            "mom": mom, "yoy": yoy, "avg3m": avg3, "sum12m": sum12,
            "latest": {"mom": _latest(mom), "yoy": _latest(yoy), "avg3m": _latest(avg3), "sum12m": _latest(sum12),
                       "sum12m_yoy": _latest(change(sum12_series, 12))},
        }
    else:
        by = dict(s)
        prev = by.get(_shift(s[-1][0], 12)) if s else None
        out["derived"] = {"latest": {"change_1y_pp": round(s[-1][1] - prev, 3) if s and prev is not None else None,
                                     "year_ago": prev}}
    return out


def _composition(series: dict[str, dict]) -> dict:
    total = series.get("CZ_HL_NEW_VOL")
    parts = [series.get(k) for k in ("CZ_HL_PURE_VOL", "CZ_HL_REFI_VOL", "CZ_HL_OTHER_VOL")]
    if not total or not total["latest"] or any(p is None or not p["latest"] for p in parts):
        return {"available": False, "note": "Needs all new business and all three components for the same month."}
    month = total["latest"]["period"]
    vals = {}
    for p in parts:
        hit = next((h["value"] for h in reversed(p["history"]) if h["period"] == month), None)  # type: ignore[index]
        if hit is None:
            return {"available": False, "note": f"Not every component has a value for {month}."}
        vals[p["business"]] = hit  # type: ignore[index]
    t = total["latest"]["value"]
    s = sum(vals.values())
    if t <= 0 or abs(s - t) / t > CONSISTENCY_TOLERANCE:
        return {"available": False, "period": month,
                "note": f"The components ({s:,.0f}) do not add up to all new business ({t:,.0f}) for {month}, so "
                        "they are not shown as shares: the definitions may differ."}
    return {"available": True, "period": month, "total": t,
            "shares": [{"business": k, "value": v, "share": round(v / t, 4)} for k, v in vals.items()]}


def _comparison(session: Session, series: dict[str, dict]) -> dict:
    """Quarterly new lending (pure new loans) against official price indices, rebased to a common quarter."""
    pure = series.get("CZ_HL_PURE_VOL")
    lending = quarterly_totals([(date.fromisoformat(h["period"]), h["value"]) for h in pure["history"]]) if pure else []
    idx: dict[str, Series] = {}
    for r in session.scalars(select(m.ReSeries).where(m.ReSeries.region_id == "CZ",
                                                      m.ReSeries.metric.in_(("flat_index", "hpi")))
                             .order_by(m.ReSeries.period)):
        idx.setdefault(r.metric, []).append((r.period, r.value))
    flats, hpi = idx.get("flat_index", []), idx.get("hpi", [])
    covered = [set(p for p, _ in s) for s in (lending, flats, hpi) if s]
    if len(covered) < 2 or not lending:
        return {"available": False, "note": "Needs ARAD new lending and at least one official price index."}
    common = sorted(set.intersection(*covered))
    if not common:
        return {"available": False, "note": "The series share no quarter."}
    base = common[0]
    return {
        "available": True, "base": _iso(base),
        "series": [x for x in (
            {"id": "lending", "label": "New housing loans, pure new (quarterly total)", "source": "ČNB ARAD",
             "points": rebase(lending, base), "yoy": change(lending, 12)},
            {"id": "flat_index", "label": "Flat prices paid (ČSÚ index)", "source": "ČSÚ",
             "points": rebase(flats, base), "yoy": change(flats, 12)} if flats else None,
            {"id": "hpi", "label": "House prices, all dwellings (Eurostat HPI)", "source": "Eurostat",
             "points": rebase(hpi, base), "yoy": change(hpi, 12)} if hpi else None,
        ) if x],
        "note": "Each series is rebased to 100 in the first quarter all of them cover. Moving together does not "
                "show that one causes the other.",
    }


UNAVAILABLE = [
    {"indicator": "Number of new housing loans",
     "reason": "Not published in ČNB ARAD's interest-rate statistics (volumes and rates only). Counts reported by "
               "the Czech Banking Association (Hypomonitor) use a different survey and are not mixed in."},
    {"indicator": "Average loan size",
     "reason": "Would need an official count of loans with the same coverage as the volume; none exists in ARAD, "
               "and a count is never inferred from volumes."},
]


def overview(session: Session, settings: Settings) -> dict:
    srcs = sources(session)
    src = srcs.get(ARAD_SOURCE.id)
    metas = {r.indicator_id: r for r in session.scalars(select(m.SeriesMetadata).where(
        m.SeriesMetadata.source_id == ARAD_SOURCE.id))}
    inds = {i.id: i for i in session.scalars(select(m.Indicator).where(m.Indicator.category == "housing_finance"))}
    series = {s.id: _series_payload(session, s, metas.get(s.id), inds.get(s.id), srcs) for s in SERIES}
    have = any(x["history"] for x in series.values())
    fallback = None
    if not series["CZ_HL_NEW_RATE"]["history"]:
        ind = session.get(m.Indicator, "CZ_MORTGAGE")
        obs = _observations(session, "CZ_MORTGAGE")
        if ind is not None and obs:
            fallback = {"name": ind.name, "description": ind.description,
                        "history": [{"period": _iso(p), "value": v} for p, v in obs],
                        "latest": {"period": _iso(obs[-1][0]), "value": obs[-1][1]},
                        "provenance": provenance(srcs.get(ind.source_id), obs[-1][0], frequency="M"),
                        "note": "The same ČNB statistic (all new business, all fixations) as redistributed by the ECB "
                                "Data Portal; shown because ARAD is not connected."}
    return {
        "configured": bool(settings.cnb_arad_api_key),
        "available": have,
        "source": {"name": "ČNB ARAD", "citation": "Source: ČNB ARAD", "url": WEB,
                   "rules_url": "https://www.cnb.cz/arad/docs/en/guide/rules.html",
                   "retrieved_at": src.last_success_at.isoformat() if src and src.last_success_at else None,
                   "last_error": src.last_error if src else None,
                   "transformations": "Changes, averages, totals, shares and rebased indices are calculated here "
                                      "from the published values; published values are not altered."},
        "series": list(series.values()),
        "composition": _composition(series),
        "comparison": _comparison(session, series),
        "unavailable": UNAVAILABLE,
        "fallback_rate": fallback,
    }
