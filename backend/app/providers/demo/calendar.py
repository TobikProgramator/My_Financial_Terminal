"""Illustrative economic calendar around the demo as-of date.

"Previous" and "actual" values are read from the simulated indicator series so the calendar never
contradicts the charts. Consensus figures and dates are illustrative; they are not a verified
schedule of real releases.
"""

from __future__ import annotations

from datetime import date, datetime

from app.providers.base import EventRecord, ObservationRecord
from app.providers.demo.catalog import SPECS


def _value(obs: list[ObservationRecord], ind: str, period: date) -> float | None:
    for o in obs:
        if o.indicator_id == ind and o.period == period:
            return o.value
    return None


def _latest(obs: list[ObservationRecord], ind: str, before: date | None = None) -> float | None:
    cands = [o for o in obs if o.indicator_id == ind and (before is None or o.period < before)]
    return max(cands, key=lambda o: o.period).value if cands else None


def events(obs: list[ObservationRecord]) -> list[EventRecord]:
    sep, aug = date(2026, 9, 1), date(2026, 8, 1)
    q2 = date(2026, 4, 1)
    ev: list[EventRecord] = [
        # --- released (actual = stored observation) -------------------------------------------
        EventRecord("cnb-2026-09-24", datetime(2026, 9, 24, 12, 30), "CZ", "CNB monetary-policy decision",
                    "rate_decision", 3, "CNB_REPO", "%", previous=3.50, consensus=3.25,
                    actual=_latest(obs, "CNB_REPO"), related_instruments=["EURCZK", "CZ10Y", "PX", "KOMB"],
                    notes="Board cut the 2-week repo rate by 25 bp."),
        EventRecord("ea-hicp-2026-10-01", datetime(2026, 10, 1, 9, 0), "EU", "Euro area HICP flash (Sep)",
                    "data_release", 3, "EA_HICP", "% YoY", previous=_value(obs, "EA_HICP", aug),
                    consensus=2.1, actual=_value(obs, "EA_HICP", sep), related_instruments=["EURUSD", "DE10Y"]),
        EventRecord("us-nfp-2026-10-02", datetime(2026, 10, 2, 12, 30), "US", "US nonfarm payrolls (Sep)",
                    "data_release", 3, "US_NFP", "k jobs", previous=_value(obs, "US_NFP", aug),
                    consensus=105, actual=_value(obs, "US_NFP", sep), related_instruments=["US2Y", "SPX"]),
        EventRecord("us-unrate-2026-10-02", datetime(2026, 10, 2, 12, 30), "US", "US unemployment rate (Sep)",
                    "data_release", 2, "US_UNRATE", "%", previous=_value(obs, "US_UNRATE", aug),
                    consensus=4.3, actual=_value(obs, "US_UNRATE", sep), related_instruments=["US2Y"]),
        EventRecord("cz-cpi-2026-10-12", datetime(2026, 10, 12, 7, 0), "CZ", "Czech CPI (Sep)",
                    "data_release", 3, "CZ_CPI", "% YoY", previous=_value(obs, "CZ_CPI", aug),
                    consensus=2.4, actual=_value(obs, "CZ_CPI", sep), related_instruments=["EURCZK", "CZ10Y"]),
        EventRecord("us-cpi-2026-10-16", datetime(2026, 10, 16, 12, 30), "US", "US CPI (Sep)",
                    "data_release", 3, "US_CPI", "% YoY", previous=_value(obs, "US_CPI", aug),
                    consensus=3.0, actual=_value(obs, "US_CPI", sep),
                    related_instruments=["US10Y", "US2Y", "SPX", "XAU", "TLT"]),
        # --- upcoming --------------------------------------------------------------------------
        EventRecord("fomc-2026-10-28", datetime(2026, 10, 28, 18, 0), "US", "FOMC rate decision",
                    "rate_decision", 3, "FED_FUNDS", "%", previous=_latest(obs, "FED_FUNDS"), consensus=3.25,
                    related_instruments=["US2Y", "US10Y", "SPX", "EURUSD", "XAU"],
                    notes="Illustrative consensus assumes a 25 bp cut."),
        EventRecord("ecb-2026-10-29", datetime(2026, 10, 29, 12, 15), "EU", "ECB monetary-policy decision",
                    "rate_decision", 3, "ECB_DFR", "%", previous=_latest(obs, "ECB_DFR"), consensus=2.00,
                    related_instruments=["EURUSD", "DE10Y", "SX5E", "EURCZK"]),
        EventRecord("us-gdp-2026-10-29", datetime(2026, 10, 29, 12, 30), "US", "US GDP advance (Q3)",
                    "data_release", 3, "US_GDP", "% QoQ saar", previous=_value(obs, "US_GDP", q2),
                    consensus=1.8, related_instruments=["SPX", "US10Y"]),
        EventRecord("cz-gdp-2026-10-30", datetime(2026, 10, 30, 9, 0), "CZ", "Czech GDP flash (Q3)",
                    "data_release", 2, "CZ_GDP", "% YoY", previous=_value(obs, "CZ_GDP", q2),
                    consensus=2.2, related_instruments=["PX", "EURCZK"]),
        EventRecord("ea-gdp-2026-10-30", datetime(2026, 10, 30, 10, 0), "EU", "Euro area GDP flash (Q3)",
                    "data_release", 2, "EA_GDP", "% YoY", previous=_value(obs, "EA_GDP", q2),
                    consensus=1.1, related_instruments=["SX5E", "EURUSD"]),
        EventRecord("ea-hicp-2026-10-30", datetime(2026, 10, 30, 10, 0), "EU", "Euro area HICP flash (Oct)",
                    "data_release", 3, "EA_HICP", "% YoY", previous=_value(obs, "EA_HICP", sep),
                    consensus=2.0, related_instruments=["EURUSD", "DE10Y"]),
        EventRecord("cnb-2026-11-05", datetime(2026, 11, 5, 12, 30), "CZ", "CNB monetary-policy decision",
                    "rate_decision", 3, "CNB_REPO", "%", previous=_latest(obs, "CNB_REPO"), consensus=3.25,
                    related_instruments=["EURCZK", "CZ10Y", "PX", "KOMB", "MONET"],
                    notes="Includes the CNB's quarterly macroeconomic forecast."),
        EventRecord("us-nfp-2026-11-06", datetime(2026, 11, 6, 13, 30), "US", "US nonfarm payrolls (Oct)",
                    "data_release", 3, "US_NFP", "k jobs", previous=_value(obs, "US_NFP", sep), consensus=90,
                    related_instruments=["US2Y", "SPX", "EURUSD"]),
        EventRecord("us-unrate-2026-11-06", datetime(2026, 11, 6, 13, 30), "US", "US unemployment rate (Oct)",
                    "data_release", 2, "US_UNRATE", "%", previous=_value(obs, "US_UNRATE", sep), consensus=4.4,
                    related_instruments=["US2Y"]),
        EventRecord("cz-cpi-2026-11-10", datetime(2026, 11, 10, 8, 0), "CZ", "Czech CPI (Oct)",
                    "data_release", 3, "CZ_CPI", "% YoY", previous=_value(obs, "CZ_CPI", sep), consensus=2.3,
                    related_instruments=["EURCZK", "CZ10Y"]),
        EventRecord("us-cpi-2026-11-12", datetime(2026, 11, 12, 13, 30), "US", "US CPI (Oct)",
                    "data_release", 3, "US_CPI", "% YoY", previous=_value(obs, "US_CPI", sep), consensus=2.9,
                    related_instruments=["US10Y", "SPX", "XAU"]),
        EventRecord("cz-mortgage-2026-11-05", datetime(2026, 11, 5, 8, 0), "CZ",
                    "Czech new-mortgage rate statistics (Oct)", "data_release", 1, "CZ_MORTGAGE", "%",
                    previous=_value(obs, "CZ_MORTGAGE", sep),
                    related_instruments=[], notes="Relevant for the real-estate affordability model."),
    ]
    # Earnings dates from the equity profiles
    for s in SPECS:
        ne = s.profile.get("next_earnings")
        if s.asset_class == "equity" and ne:
            d = date.fromisoformat(ne)
            ev.append(EventRecord(f"earn-{s.id.lower()}-{ne}", datetime(d.year, d.month, d.day, 21, 0),
                                  s.region, f"{s.name} quarterly results", "earnings",
                                  3 if s.id in {"NVDA", "AAPL", "MSFT"} else 2,
                                  related_instruments=[s.id]))
    return ev
