"""Cross-asset comparison.

Design rules that keep comparisons honest:

* Price instruments are rebased to 100 on the first common date and compared by % return.
* Yields are never rebased: they appear on their own panel as basis-point changes.
* Returns are in each instrument's native currency; mixing currencies triggers an explicit warning.
* Calendars are aligned to weekday trading dates when any weekday instrument is present; the
  number of forward-filled points is disclosed per series.
* A period longer than an instrument's history is reported as missing, never as a partial figure.
"""

from __future__ import annotations

import math

import numpy as np
from sqlalchemy.orm import Session

from app import models as m
from app.services import analytics as an
from app.services.market import _num, summary
from app.services.series import cache

MAX_COMPARE = 8


def compare(session: Session, ids: list[str], range_key: str = "1Y") -> dict:
    ids = [i.upper() for i in ids if i.strip()][:MAX_COMPARE]
    series = cache.get_all(session)
    warnings: list[dict] = []
    insts: list[m.Instrument] = []
    for iid in ids:
        inst = session.get(m.Instrument, iid)
        if inst is None:
            warnings.append({"code": "unknown_instrument", "message": f"{iid} is not in the dataset."})
        elif iid not in series:
            warnings.append({"code": "no_data", "message": f"No price history is available for {iid}."})
        else:
            insts.append(inst)
    if not insts:
        return {"range": range_key, "instruments": [], "dates": [], "price_series": {}, "yield_series": {},
                "metrics": [], "correlation": {}, "warnings": warnings}

    end = max(series[i.id].last_date for i in insts)
    first = min(series[i.id].dates[0] for i in insts)
    start = an.range_start(range_key, end, first)
    calendar, aligned, filled = an.align(
        {i.id: (series[i.id].dates, series[i.id].close, i.calendar) for i in insts}, start, end)

    price_insts = [i for i in insts if i.quote_type == "price"]
    yield_insts = [i for i in insts if i.quote_type == "yield"]
    price_series: dict[str, list[float | None]] = {}
    yield_series: dict[str, list[float | None]] = {}
    changes: dict[str, np.ndarray] = {}
    metrics: list[dict] = []
    ppy = 252 if any(i.calendar == "weekdays" for i in insts) else 365

    for inst in insts:
        arr = aligned[inst.id]
        valid = np.where(np.isfinite(arr))[0]
        s = series[inst.id]
        row: dict = {
            "id": inst.id, "name": inst.name, "asset_class": inst.asset_class, "quote_type": inst.quote_type,
            "currency": inst.currency, "calendar": inst.calendar, "filled_points": filled[inst.id],
            "first_available": s.dates[0].isoformat(),
        }
        if len(valid) == 0 or valid[0] > 0:
            row["history_note"] = ("History starts after the selected window opens; figures cover the "
                                   "available part only." if len(valid) else "No data in window.")
        if len(valid) < 2:
            metrics.append(row)
            continue
        i0, i1 = valid[0], valid[-1]
        if inst.quote_type == "price":
            base = arr[i0]
            price_series[inst.id] = [None if not math.isfinite(v) else round(float(v / base * 100), 3) for v in arr]
            r = np.diff(np.log(arr))
            changes[inst.id] = r
            total = float(arr[i1] / arr[i0] - 1)
            years = (calendar[i1] - calendar[i0]).days / 365.25
            dd, pk, tr = an.max_drawdown(arr[i0:i1 + 1])
            rr = r[np.isfinite(r)]
            row.update({
                "total_return": _num(total),
                "absolute_change": _num(float(arr[i1] - arr[i0])),
                "start_value": _num(float(arr[i0])),
                "end_value": _num(float(arr[i1])),
                "annualised_return": _num((1 + total) ** (1 / years) - 1) if years >= 0.99 else None,
                "volatility": _num(float(np.std(rr, ddof=1) * math.sqrt(ppy))) if len(rr) > 10 else None,
                "max_drawdown": _num(dd),
                "best_day": _num(float(np.exp(rr.max()) - 1)) if len(rr) else None,
                "worst_day": _num(float(np.exp(rr.min()) - 1)) if len(rr) else None,
            })
            vol = row["volatility"]
            ann = row["annualised_return"] if row["annualised_return"] is not None else (
                total / years if years > 0 else None)
            row["return_to_vol"] = _num(ann / vol, 2) if vol and ann is not None else None
        else:
            yield_series[inst.id] = [None if not math.isfinite(v) else round(float((v - arr[i0]) * 100), 2)
                                     for v in arr]
            d = np.diff(arr) * 100
            changes[inst.id] = d
            dd_ = d[np.isfinite(d)]
            row.update({
                "change_bp": _num(float((arr[i1] - arr[i0]) * 100), 1),
                "start_value": _num(float(arr[i0])),
                "end_value": _num(float(arr[i1])),
                "range_bp": _num(float((np.nanmax(arr) - np.nanmin(arr)) * 100), 1),
                "volatility_bp": _num(float(np.std(dd_, ddof=1) * math.sqrt(ppy)), 1) if len(dd_) > 10 else None,
            })
        metrics.append(row)

    currencies = sorted({i.currency for i in price_insts})
    if len(currencies) > 1:
        warnings.append({"code": "mixed_currency",
                         "message": f"Returns are in native currencies ({', '.join(currencies)}); no FX "
                                    "conversion is applied, so currency moves are not reflected."})
    if yield_insts and price_insts:
        warnings.append({"code": "yields_separate",
                         "message": "Bond yields are shown separately as basis-point changes. A percentage "
                                    "change of a yield is not an investment return."})
    if any(i.calendar == "daily" for i in insts) and any(i.calendar == "weekdays" for i in insts):
        warnings.append({"code": "calendar_aligned",
                         "message": "7-day (crypto) series are sampled on weekday trading dates so all lines "
                                    "share one calendar; weekend moves appear on the following Monday."})
    if any(r.get("history_note") for r in metrics):
        warnings.append({"code": "short_history",
                         "message": "At least one instrument has less history than the selected range."})
    fx = [i for i in insts if i.asset_class == "fx"]
    if fx:
        warnings.append({"code": "fx_direction",
                         "message": "Currency pairs show the price of the base currency in the quote currency; "
                                    "a rising EUR/CZK means a weaker koruna."})

    corr = an.correlation_matrix(changes)
    return {
        "range": range_key,
        "start": calendar[0].isoformat() if calendar else None,
        "end": calendar[-1].isoformat() if calendar else None,
        "instruments": [summary(i, series[i.id]) for i in insts],
        "dates": [d.isoformat() for d in calendar],
        "price_series": price_series,
        "yield_series": yield_series,
        "metrics": metrics,
        "correlation": corr,
        "correlation_basis": "Daily log returns (prices) and daily bp changes (yields) on the aligned calendar.",
        "warnings": warnings,
    }
