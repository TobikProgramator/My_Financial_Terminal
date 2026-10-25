"""Cross-asset comparison.

Design rules that keep comparisons honest:

* Price instruments are rebased to 100 on the first common date and compared by % return.
* Yields are never rebased: they appear on their own panel as basis-point changes.
* Returns are in each instrument's native currency unless a target currency is requested; then prices
  are converted with daily FX on the same calendar, and the FX series used (and their sources) are
  disclosed. Currencies without an FX series stay native, with a warning.
* Mixing simulated and real series is allowed but always flagged.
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
CURRENCIES = ("USD", "EUR", "CZK")


def _units_per_eur(session: Session, series: dict, calendar: list) -> tuple[dict[str, np.ndarray], list[str]]:
    """Daily 'units of currency per 1 EUR' for each currency we can derive, plus the FX ids used."""
    def s(iid: str) -> np.ndarray | None:
        x = series.get(iid)
        return an.sample_on(calendar, x.dates, x.close) if x is not None else None

    eurusd, eurczk, gbpusd, usdjpy, usdchf = (s(i) for i in ("EURUSD", "EURCZK", "GBPUSD", "USDJPY", "USDCHF"))
    out: dict[str, np.ndarray] = {"EUR": np.ones(len(calendar))}
    used: list[str] = []
    if eurusd is not None:
        out["USD"] = eurusd
        used.append("EURUSD")
        if gbpusd is not None:
            out["GBP"] = eurusd / gbpusd
            used.append("GBPUSD")
        if usdjpy is not None:
            out["JPY"] = eurusd * usdjpy
            used.append("USDJPY")
        if usdchf is not None:
            out["CHF"] = eurusd * usdchf
            used.append("USDCHF")
    if eurczk is not None:
        out["CZK"] = eurczk
        used.append("EURCZK")
    return out, used


def compare(session: Session, ids: list[str], range_key: str = "1Y", currency: str | None = None,
            benchmark: str | None = None, window: int = 63) -> dict:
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

    converted: dict[str, str] = {}  # instrument -> currency its prices are expressed in
    if currency:
        per_eur, fx_used = _units_per_eur(session, series, calendar)
        not_convertible = sorted({i.currency for i in insts if i.quote_type == "price" and i.currency != currency
                                  and (i.currency not in per_eur or currency not in per_eur)})
        for inst in insts:
            if inst.quote_type != "price" or inst.currency == currency or inst.currency in not_convertible:
                continue
            aligned[inst.id] = aligned[inst.id] * per_eur[currency] / per_eur[inst.currency]
            converted[inst.id] = currency
        if converted:
            needed_ccys = {i.currency for i in insts if i.id in converted} | {currency}
            pair_for = {"USD": ["EURUSD"], "CZK": ["EURCZK"], "GBP": ["EURUSD", "GBPUSD"], "JPY": ["EURUSD", "USDJPY"],
                        "CHF": ["EURUSD", "USDCHF"], "EUR": []}
            fx_used = [f for f in fx_used if any(f in pair_for.get(c, []) for c in needed_ccys)]
            srcs = {fid: series[fid].source_id for fid in fx_used if fid in series}
            fx_sources = sorted({session.get(m.DataSource, sid).name for sid in srcs.values()
                                 if session.get(m.DataSource, sid) is not None})
            warnings.append({"code": "fx_converted",
                             "message": f"Prices converted to {currency} with daily FX on the same calendar "
                                        f"({', '.join(fid for fid in fx_used)}; sources: {'; '.join(fx_sources)}). "
                                        "Converted returns include currency moves."})
        if not_convertible:
            warnings.append({"code": "fx_unavailable",
                             "message": f"No FX series to convert {', '.join(not_convertible)} into {currency}; "
                                        "those instruments stay in their native currency."})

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
        src = session.get(m.DataSource, s.source_id)
        row: dict = {
            "id": inst.id, "name": inst.name, "asset_class": inst.asset_class, "quote_type": inst.quote_type,
            "currency": converted.get(inst.id, inst.currency), "native_currency": inst.currency,
            "calendar": inst.calendar, "filled_points": filled[inst.id],
            "first_available": s.dates[0].isoformat(),
            "source_id": s.source_id, "source_name": src.name if src else None,
            "is_demo": bool(src.is_demo) if src else True,
        }
        if len(valid) == 0 or (calendar[valid[0]] - calendar[0]).days > an.HISTORY_SLACK_DAYS:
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

    currencies = sorted({converted.get(i.id, i.currency) for i in price_insts})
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

    demo_flags = {r.get("is_demo") for r in metrics if "is_demo" in r}
    if demo_flags == {True, False}:
        sim = [r["id"] for r in metrics if r.get("is_demo")]
        warnings.append({"code": "mixed_sources",
                         "message": f"This comparison mixes real and simulated series. Simulated: {', '.join(sim)}. "
                                    "Relationships involving simulated series are not real market evidence."})

    absolute = {iid: [None if not math.isfinite(v) else round(float(v), 6) for v in aligned[iid]]
                for iid in price_series}
    relative: dict[str, list[float | None]] = {}
    rolling: dict[str, list[float | None]] = {}
    bench = benchmark.upper() if benchmark else None
    if bench and bench in aligned and bench in changes:
        if bench in price_series:
            b = np.array([np.nan if v is None else v for v in price_series[bench]], dtype=float)
            for iid, vals in price_series.items():
                if iid == bench:
                    continue
                a = np.array([np.nan if v is None else v for v in vals], dtype=float)
                rel = a / b * 100
                relative[iid] = [None if not math.isfinite(v) else round(float(v), 3) for v in rel]
        for iid, ch in changes.items():
            if iid == bench:
                continue
            rc = an.rolling_correlation(ch, changes[bench], window)
            rolling[iid] = [None] + [None if not math.isfinite(v) else round(float(v), 3) for v in rc]
        if any(i.calendar == "daily" for i in insts):
            warnings.append({"code": "rolling_calendar",
                             "message": "Rolling correlation uses changes on the aligned calendar, so weekend "
                                        "crypto moves are counted on the following weekday."})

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
        "absolute_series": absolute,
        "currency": currency,
        "benchmark": bench if relative or rolling else None,
        "relative_series": relative,
        "rolling_correlation": rolling,
        "rolling_window": window,
        "correlation_basis": "Daily log returns (prices) and daily bp changes (yields) on the aligned calendar.",
        "warnings": warnings,
    }
