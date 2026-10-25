"""ČNB ARAD (the Czech National Bank's time-series database): new loans for house purchase.

API (ARAD-REST-API specification v1.4, https://www.cnb.cz/docs/arad20/dokumentace/arad_rest_api_en.pdf):

* base URL ``https://www.cnb.cz/aradb/api/v1``; ``GET /updates`` (last update and period range per indicator),
  ``GET /indicators`` (name, frequency, unit, unit multiplier), ``GET /data`` (indicator_id;snapshot_id;period;value)
* authentication: the user's key in the **query parameter** ``api_key`` (the only documented method), so every
  URL carries the secret: URLs are redacted in every error and log line, and the key is never stored
* output: semicolon-separated text, Windows-1250, header row; periods as ``YYYYMMDD`` (the last day of the month);
  ``decimal_separator=point`` is requested; a bad argument returns HTTP 400 with ``{"code", "message": {cs, en}}``
* usage rules (https://www.cnb.cz/arad/docs/en/guide/rules.html): cite "Source: ČNB ARAD", state any changes
  made to the data, no excessive requests or disproportionately large downloads (the account can be locked)

Request budget per refresh: one ``/updates`` call for all series. Only when ARAD reports a newer update (or a
series has no data yet) does it also call ``/indicators`` and one ``/data`` for the changed series.

Series: MFI interest-rate statistics, new business, loans to households (incl. NPISH) for house purchase, CZK,
reporting banks including building societies, monthly. Codes follow ARAD's MIR coding (``OBJ`` volume, ``IRS``
rate; the digit after the fixation code is the business type: 1 all new business, 2 refinancing, 3 pure new
loans incl. top-ups, 4 other new agreements). Every code is checked against ARAD's own metadata (it must exist,
be monthly and have the expected unit) before any of its data is used; a mismatch makes the series unavailable,
never substituted. ARAD publishes no count of new loans here, so an average loan size cannot be derived.
"""

from __future__ import annotations

import csv
import io
import logging
from dataclasses import dataclass
from datetime import date, datetime

import httpx

from app.providers.base import (
    HttpProvider,
    IndicatorRecord,
    ObservationRecord,
    ProviderBundle,
    ProviderError,
    SourceInfo,
    redact,
)

log = logging.getLogger("fi.arad")

API = "https://www.cnb.cz/aradb/api/v1"
WEB = "https://www.cnb.cz/arad/#/en/home"
HISTORY_FROM = "20030101"

ARAD_SOURCE = SourceInfo(
    id="cnb_arad",
    name="ČNB ARAD",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url=WEB,
    license_note="Source: ČNB ARAD. Czech National Bank MFI interest-rate statistics (new business); reused under "
                 "the ARAD data use rules. Derived figures (changes, averages, shares) are calculated here.",
)


@dataclass(frozen=True)
class SeriesSpec:
    id: str  # internal indicator id
    arad_id: str
    kind: str  # "volume" | "rate"
    business: str  # "all" | "pure_new" | "refinancing" | "other_new"
    name: str
    definition: str


_SCOPE = ("loans to households (incl. non-profit institutions serving households) for house purchase, in CZK, "
          "granted by banks including building societies; new business in the month")
SERIES: tuple[SeriesSpec, ...] = (
    SeriesSpec("CZ_HL_NEW_VOL", "SMIRNOOBUVMOBJ305CZK011111", "volume", "all",
               "New housing loans: all new business",
               f"Volume of all new business: {_SCOPE}. Includes pure new loans, refinancing and other renegotiations."),
    SeriesSpec("CZ_HL_PURE_VOL", "SMIRNOOBUVMOBJ305CZK013111", "volume", "pure_new",
               "New housing loans: pure new loans incl. top-ups",
               f"Volume of loans that enter the economy for the first time, including increases of existing loans: "
               f"{_SCOPE}. Excludes refinancing and other renegotiations."),
    SeriesSpec("CZ_HL_REFI_VOL", "SMIRNOOBUVMOBJ305CZK012111", "volume", "refinancing",
               "New housing loans: refinancing",
               f"Volume of loans refinanced from another institution: {_SCOPE}."),
    SeriesSpec("CZ_HL_OTHER_VOL", "SMIRNOOBUVMOBJ305CZK014111", "volume", "other_new",
               "New housing loans: other new agreements",
               f"Volume of renegotiated existing loans (e.g. at a rate refixation) at the same institution: {_SCOPE}."),
    SeriesSpec("CZ_HL_NEW_RATE", "SMIRNOOBUVMIRS305CZK011111", "rate", "all",
               "Interest rate on new housing loans: all new business",
               f"Volume-weighted average agreed annual interest rate on all new business: {_SCOPE}."),
    SeriesSpec("CZ_HL_PURE_RATE", "SMIRNOOBUVMIRS305CZK013111", "rate", "pure_new",
               "Interest rate on new housing loans: pure new loans",
               f"Volume-weighted average agreed annual interest rate on pure new loans incl. top-ups: {_SCOPE}."),
)
BY_ARAD = {s.arad_id: s for s in SERIES}


@dataclass
class SeriesMetaRecord:
    """Official metadata of one external series, as published (None = not reported in this run)."""

    indicator_id: str
    external_id: str
    official_name: str | None = None
    unit: str | None = None
    unit_multiplier: str | None = None
    frequency: str | None = None
    update_date: datetime | None = None
    data_from: date | None = None
    data_to: date | None = None
    status: str = "ok"  # ok | unavailable | incompatible
    notes: str | None = None


def parse_table(content: bytes) -> list[dict[str, str]]:
    """ARAD text output: Windows-1250, semicolon-separated, header on the first line, CRLF."""
    text = content.decode("cp1250")
    if text.lstrip().startswith(("{", "<")):
        raise ProviderError("ČNB ARAD: expected a table but received another format")
    rows = list(csv.DictReader(io.StringIO(text), delimiter=";"))
    return [{(k or "").strip().lower(): (v or "").strip() for k, v in r.items()} for r in rows]


def parse_period(s: str) -> date:
    """'20260831' -> 2026-08-01: monthly observations are stored as the first day of their month."""
    d = datetime.strptime(s.strip(), "%Y%m%d").date()
    return d.replace(day=1)


def parse_stamp(s: str) -> datetime | None:
    s = s.strip()
    for fmt in ("%Y%m%d%H%M%S", "%Y%m%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def parse_number(s: str) -> float | None:
    s = s.strip().replace(" ", "").replace(" ", "")
    if s in ("", "NULL", "null", "NaN"):
        return None  # a missing observation, never zero
    try:
        return float(s.replace(",", "."))
    except ValueError:
        return None


def _col(row: dict[str, str], *names: str) -> str:
    for n in names:
        if n in row:
            return row[n]
    return ""


def check_metadata(spec: SeriesSpec, row: dict[str, str] | None) -> tuple[str, str | None]:
    """Is this the series we expect? Returns (status, reason)."""
    if row is None:
        return "unavailable", f"{spec.arad_id} is not in ARAD (discontinued or not published)."
    freq = _col(row, "frequency_code").upper()
    unit = _col(row, "unit").lower()
    if freq not in ("M", "MON", "MONTHLY") and not freq.startswith("M"):
        return "incompatible", f"{spec.arad_id} is published with frequency {freq or '?'}, not monthly."
    if spec.kind == "volume" and not any(t in unit for t in ("kč", "czk", "korun")):
        return "incompatible", f"{spec.arad_id} has unit '{unit}', not an amount in CZK."
    if spec.kind == "rate" and "%" not in unit and "procent" not in unit and "percent" not in unit:
        return "incompatible", f"{spec.arad_id} has unit '{unit}', not a percentage."
    return "ok", None


class ARADProvider(HttpProvider):
    source = ARAD_SOURCE
    covers_indicators = tuple(s.id for s in SERIES)
    min_interval_seconds = 1.0

    def __init__(self, api_key: str, known_updates: dict[str, datetime] | None = None,
                 have_data: set[str] | None = None, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)
        self.api_key = api_key
        self.known_updates = known_updates or {}
        self.have_data = have_data or set()

    def _get(self, path: str, params: dict[str, str]) -> bytes:
        """GET with the key added; errors name the redacted URL only, never the key."""
        if not self.api_key:
            raise ProviderError("ČNB ARAD: CNB_ARAD_API_KEY is not set")
        self.limiter.wait()
        url = f"{API}{path}"
        try:
            r = self.client.get(url, params={**params, "api_key": self.api_key})
        except httpx.TimeoutException:
            raise ProviderError(f"ČNB ARAD: timed out ({path})") from None
        except httpx.HTTPError as exc:
            raise ProviderError(f"ČNB ARAD: request failed ({type(exc).__name__}, {path})") from None
        safe = redact(r.request.url)
        if r.status_code == 200:
            return r.content
        message = None
        try:
            body = r.json()
            m = body.get("message")
            message = (m.get("en") or m.get("cs")) if isinstance(m, dict) else m if isinstance(m, str) else None
        except (ValueError, AttributeError):
            pass
        if message and self.api_key in message:
            message = message.replace(self.api_key, "***")
        if r.status_code == 400 and message and "api_key" in message:
            raise ProviderError(f"ČNB ARAD: the API key was rejected ({message}). Check CNB_ARAD_API_KEY.")
        if r.status_code in (401, 403):
            raise ProviderError(f"ČNB ARAD: access refused (HTTP {r.status_code}); the key may be invalid or the "
                                "account temporarily locked for excessive load.")
        if r.status_code == 429:
            raise ProviderError("ČNB ARAD: too many requests (HTTP 429); requests paused until the next refresh.")
        raise ProviderError(f"ČNB ARAD: HTTP {r.status_code} for {safe}" + (f": {message}" if message else ""))

    def fetch(self) -> ProviderBundle:
        ids = ",".join(s.arad_id for s in SERIES)
        updates = {_col(r, "indicator_id"): r for r in parse_table(self._get("/updates", {"indicator_id_list": ids}))}
        meta: dict[str, SeriesMetaRecord] = {}
        changed: list[SeriesSpec] = []
        for s in SERIES:
            u = updates.get(s.arad_id)
            rec = SeriesMetaRecord(s.id, s.arad_id)
            if u is None:
                rec.status, rec.notes = "unavailable", f"{s.arad_id} is not in ARAD (discontinued or not published)."
            else:
                rec.update_date = parse_stamp(_col(u, "update_date"))
                rec.data_from = parse_period(_col(u, "data_from")) if _col(u, "data_from") else None
                rec.data_to = parse_period(_col(u, "data_to")) if _col(u, "data_to") else None
                known = self.known_updates.get(s.arad_id)
                if s.id not in self.have_data or known is None or rec.update_date is None or rec.update_date > known:
                    changed.append(s)
            meta[s.arad_id] = rec
        notes: list[str] = [m.notes for m in meta.values() if m.notes]
        if not changed:
            return ProviderBundle(series_meta=list(meta.values()),
                                  notes=notes + ["no new ARAD data since the last retrieval; nothing downloaded"])

        catalogue = {_col(r, "indicator_id"): r for r in parse_table(
            self._get("/indicators", {"indicator_id_list": ",".join(s.arad_id for s in changed), "lang": "en"}))}
        valid: list[SeriesSpec] = []
        indicators: list[IndicatorRecord] = []
        for s in changed:
            row = catalogue.get(s.arad_id)
            rec = meta[s.arad_id]
            status, reason = check_metadata(s, row)
            rec.status, rec.notes = status, reason
            if row is not None:
                rec.official_name = _col(row, "indicator_name") or None
                rec.frequency = _col(row, "frequency_name", "frequency_code") or None
                rec.unit = _col(row, "unit") or None
                rec.unit_multiplier = _col(row, "unit_mult_name", "unit mult_name") or None
            if status != "ok":
                notes.append(reason or f"{s.arad_id}: unusable")
                continue
            valid.append(s)
            unit = "%" if s.kind == "rate" else _unit_label(rec.unit, rec.unit_multiplier)
            indicators.append(IndicatorRecord(s.id, s.name, "CZ", "housing_finance", unit[:24], "M", s.definition))
        obs: list[ObservationRecord] = []
        if valid:
            rows = parse_table(self._get("/data", {"indicator_id_list": ",".join(s.arad_id for s in valid),
                                                   "period_from": HISTORY_FROM, "period_sort": "asc",
                                                   "decimal_separator": "point"}))
            missing: dict[str, int] = {}
            for r in rows:
                s = BY_ARAD.get(_col(r, "indicator_id"))
                if s is None or s not in valid or _col(r, "snapshot_id") not in ("", "NULL", "null"):
                    continue
                v = parse_number(_col(r, "value"))
                if v is None:
                    missing[s.id] = missing.get(s.id, 0) + 1
                    continue
                obs.append(ObservationRecord(s.id, parse_period(_col(r, "period")), v,
                                             released_at=meta[s.arad_id].update_date.date()
                                             if meta[s.arad_id].update_date else None))
            notes += [f"{k}: {n} period(s) without a value, left empty" for k, n in missing.items()]
            got = {o.indicator_id for o in obs}
            for s in valid:
                if s.id not in got:
                    meta[s.arad_id].status = "unavailable"
                    notes.append(f"{s.arad_id}: ARAD returned no observations")
        return ProviderBundle(indicators=[i for i in indicators if i.id in {o.indicator_id for o in obs}],
                              observations=obs, series_meta=list(meta.values()), notes=notes)


def _unit_label(unit: str | None, mult: str | None) -> str:
    """As published, e.g. 'CZK' + 'millions' -> 'CZK millions'. Values are never rescaled."""
    u = (unit or "").strip()
    m = (mult or "").strip()
    if not m or m.lower() in ("units", "jednotky", "1"):
        return u or "?"
    return f"{u} {m}".strip()
