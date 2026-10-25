"""Czech Statistical Office (ČSÚ) DataStat API, JSON-stat. Public, no API key.

Selection ``WCEN01T04`` ("Index spotřebitelských cen") returns the last twelve months of the national
consumer price index. The ``6134J02`` measure (same month of the previous year = 100) minus 100 is the
headline year-on-year inflation the ČSÚ publishes. This preset only covers twelve months.

Housing (``CZSOHousingProvider``), all for Czechia and the 14 regions, verified against the live API:

* ``CEN0402T02`` - average purchase price per m2 of flats and of family houses, annual since 2019.
  Realised prices from the land registry (ČÚZK), i.e. transactions, not asking prices; an average of
  whatever sold that year, so it moves with the mix of properties as well as with prices.
* ``CEN0401T02`` - flat price index (2015 = 100), quarterly since 2015, from the same registry data.
* ``WREG0303``   - average gross monthly wage (full-time equivalent), annual; the preset carries 2019
  and the last three years.

There is no official regional rent statistic, so rents and rental yields are not supplied.
"""

from __future__ import annotations

from datetime import date

import httpx

from app.providers.base import (
    HttpProvider,
    ObservationRecord,
    ProviderBundle,
    ProviderError,
    ReSeriesRecord,
    SourceInfo,
)
from app.providers.czregions import BY_NUTS, region_records

URL = "https://data.csu.gov.cz/api/dotaz/v1/data/vybery/WCEN01T04"
YOY_MEASURE = "6134J02"  # "Stejné období předchozího roku = 100"

CZSO_SOURCE = SourceInfo(
    id="czso",
    name="Czech Statistical Office - DataStat",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url="https://data.csu.gov.cz/",
    license_note="ČSÚ open data, reused with attribution. National CPI, year-on-year; last 12 months only.",
)


def parse_cpi(payload: dict) -> list[tuple[date, float]]:
    try:
        dims, sizes, values = payload["id"], payload["size"], payload["value"]
        cat = {k: payload["dimension"][k]["category"]["index"] for k in dims}
    except (KeyError, TypeError) as exc:
        raise ProviderError(f"ČSÚ: malformed JSON-stat ({exc})") from exc
    time_dim = next((k for k in dims if k.startswith("Cas")), None)
    if time_dim is None or "IndicatorType" not in dims or YOY_MEASURE not in cat["IndicatorType"]:
        raise ProviderError("ČSÚ: response does not contain the year-on-year CPI measure")
    strides = []
    acc = 1
    for n in reversed(sizes):
        strides.insert(0, acc)
        acc *= n
    out = []
    for label, t in cat[time_dim].items():
        pos = 0
        for k, stride in zip(dims, strides, strict=True):
            idx = t if k == time_dim else cat["IndicatorType"][YOY_MEASURE] if k == "IndicatorType" else 0
            pos += idx * stride
        v = values[pos] if isinstance(values, list) else values.get(str(pos))
        if v is None:
            continue
        y, mth = label.split("-")[:2]
        out.append((date(int(y), int(mth), 1), round(float(v) - 100, 2)))
    if not out:
        raise ProviderError("ČSÚ: no CPI observations")
    return sorted(out)


class CZSOProvider(HttpProvider):
    source = CZSO_SOURCE
    covers_indicators = ("CZ_CPI",)

    def __init__(self, timeout: float = 20.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)

    def fetch(self) -> ProviderBundle:
        rows = parse_cpi(self.get(URL).json())
        return ProviderBundle(observations=[ObservationRecord("CZ_CPI", d, v) for d, v in rows])


DATASTAT = "https://data.csu.gov.cz/api/dotaz/v1/data/vybery"
PRICES, INDEX, WAGES = "CEN0402T02", "CEN0401T02", "WREG0303"
PROPERTY_METRIC = {"10602": "flat_price_m2", "10302": "house_price_m2"}  # "Byty", "Rodinné domy"

CZSO_HOUSING_SOURCE = SourceInfo(
    id="czso_housing",
    name="Czech Statistical Office - property prices and wages",
    kind="official",
    is_demo=False,
    freshness="periodic",
    url="https://data.csu.gov.cz/",
    license_note="ČSÚ open data, reused with attribution. Realised property prices from land-registry (ČÚZK) "
                 "data; annual and quarterly, published with a lag of several months.",
)


def jsonstat_cells(payload: dict) -> list[tuple[dict[str, str], float]]:
    """Every non-empty cell of a JSON-stat dataset as ({dimension: category code}, value)."""
    try:
        dims, sizes, values = payload["id"], payload["size"], payload["value"]
        codes = {k: {i: c for c, i in payload["dimension"][k]["category"]["index"].items()} for k in dims}
    except (KeyError, TypeError, AttributeError) as exc:
        raise ProviderError(f"ČSÚ: malformed JSON-stat ({exc})") from exc
    cells = values.items() if isinstance(values, dict) else enumerate(values)
    out = []
    for pos, v in cells:
        if v is None:
            continue
        pos, key = int(pos), {}
        for k, n in zip(reversed(dims), reversed(sizes), strict=True):
            pos, i = divmod(pos, n)
            key[k] = codes[k][i]
        out.append((key, float(v)))
    return out


def _period(code: str) -> date:
    """'2025' -> 2025-01-01, '2025-Q4' -> 2025-10-01."""
    if "-Q" in code:
        y, q = code.split("-Q")
        return date(int(y), (int(q) - 1) * 3 + 1, 1)
    return date(int(code), 1, 1)


def _roles(payload: dict) -> tuple[str, str]:
    try:
        return payload["role"]["geo"][0], payload["role"]["time"][0]
    except (KeyError, IndexError, TypeError) as exc:
        raise ProviderError(f"ČSÚ: dataset without geo/time roles ({exc})") from exc


def parse_housing(payload: dict, metric_of) -> list[ReSeriesRecord]:
    """``metric_of(cell)`` names the metric for a cell, or None to skip it."""
    geo, time = _roles(payload)
    out = []
    for key, v in jsonstat_cells(payload):
        region, metric = BY_NUTS.get(key[geo]), metric_of(key)
        if region and metric:
            out.append(ReSeriesRecord(region, metric, _period(key[time]), round(v, 1)))
    return out


class CZSOHousingProvider(HttpProvider):
    source = CZSO_HOUSING_SOURCE

    def __init__(self, timeout: float = 30.0, client: httpx.Client | None = None):
        super().__init__(timeout, client)

    def fetch(self) -> ProviderBundle:
        def property_metric(k: dict[str, str]) -> str | None:
            return PROPERTY_METRIC.get(next((v for d, v in k.items() if d.startswith("REPRCEN")), ""))

        rows = parse_housing(self.get(f"{DATASTAT}/{PRICES}").json(), property_metric)
        rows += parse_housing(self.get(f"{DATASTAT}/{INDEX}").json(),
                              lambda k: "flat_index" if k.get("TYPUDAJENEM") == "IZ2015" else None)
        rows += parse_housing(self.get(f"{DATASTAT}/{WAGES}").json(), lambda k: "wage")
        need = {"flat_price_m2", "house_price_m2", "flat_index", "wage"}
        missing = need - {r.metric for r in rows}
        if missing:
            raise ProviderError(f"ČSÚ housing: no {', '.join(sorted(missing))} in the response")
        return ProviderBundle(regions=region_records(), re_series=rows)
