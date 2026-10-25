"""Basic data-quality checks applied to every provider bundle before persistence."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date

from app.providers.base import BarRecord, ObservationRecord, ReSeriesRecord


@dataclass
class ValidationReport:
    accepted: int = 0
    rejected: int = 0
    reasons: dict[str, int] = field(default_factory=dict)

    def reject(self, reason: str) -> None:
        self.rejected += 1
        self.reasons[reason] = self.reasons.get(reason, 0) + 1

    def summary(self) -> str:
        if not self.rejected:
            return f"{self.accepted} accepted"
        detail = ", ".join(f"{k}: {v}" for k, v in sorted(self.reasons.items()))
        return f"{self.accepted} accepted, {self.rejected} rejected ({detail})"


def _finite(x: float | None) -> bool:
    return x is None or (isinstance(x, int | float) and math.isfinite(x))


def validate_bars(
    bars: list[BarRecord], quote_types: dict[str, str], today: date, report: ValidationReport
) -> list[BarRecord]:
    seen: set[tuple[str, date]] = set()
    out: list[BarRecord] = []
    for b in bars:
        key = (b.instrument_id, b.date)
        if b.instrument_id not in quote_types:
            report.reject("unknown_instrument")
            continue
        if key in seen:
            report.reject("duplicate")
            continue
        if b.date > today:
            report.reject("future_date")
            continue
        if not all(_finite(v) for v in (b.close, b.open, b.high, b.low, b.volume)):
            report.reject("non_finite")
            continue
        if quote_types[b.instrument_id] == "price" and b.close <= 0:
            report.reject("non_positive_price")
            continue
        if b.high is not None and b.low is not None and b.high < b.low:
            report.reject("high_below_low")
            continue
        if b.volume is not None and b.volume < 0:
            report.reject("negative_volume")
            continue
        seen.add(key)
        out.append(b)
        report.accepted += 1
    return out


def validate_observations(
    obs: list[ObservationRecord], known: set[str], report: ValidationReport
) -> list[ObservationRecord]:
    out: list[ObservationRecord] = []
    seen: set[tuple[str, date]] = set()
    for o in obs:
        key = (o.indicator_id, o.period)
        if o.indicator_id not in known:
            report.reject("unknown_indicator")
        elif key in seen:
            report.reject("duplicate")
        elif not _finite(o.value):
            report.reject("non_finite")
        else:
            seen.add(key)
            out.append(o)
            report.accepted += 1
    return out


RE_METRICS = {"flat_price_m2", "house_price_m2", "flat_index", "wage", "hpi"}


def validate_re_series(rows: list[ReSeriesRecord], report: ValidationReport) -> list[ReSeriesRecord]:
    """Prices, indices and wages are strictly positive; anything else is a parsing error upstream."""
    out: list[ReSeriesRecord] = []
    seen: set[tuple[str, str, date]] = set()
    for o in rows:
        key = (o.region_id, o.metric, o.period)
        if o.metric not in RE_METRICS:
            report.reject("unknown_metric")
        elif key in seen:
            report.reject("duplicate")
        elif not _finite(o.value) or o.value <= 0:
            report.reject("non_positive")
        else:
            seen.add(key)
            out.append(o)
            report.accepted += 1
    return out
