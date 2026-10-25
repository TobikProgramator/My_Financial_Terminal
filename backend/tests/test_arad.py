"""ČNB ARAD integration: adapter, persistence, derived figures and API. Mocked HTTP only.

Responses follow the ARAD-REST-API specification v1.4 (semicolon-separated, Windows-1250, YYYYMMDD periods);
the values are test fixtures, not ČNB data.
"""

import logging
from datetime import date, datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.config import Settings, get_settings
from app.ingestion.pipeline import arad_provider, run_provider
from app.main import app
from app.providers.arad import SERIES, ARADProvider, parse_number, parse_period, parse_table
from app.providers.base import ProviderError
from app.services import housing_finance as hf
from tests.test_real_only import fresh_session

KEY = "arad-SECRET-key-987"
VOL = [s for s in SERIES if s.kind == "volume"]
RATE = [s for s in SERIES if s.kind == "rate"]


def table(rows: list[list[str]]) -> bytes:
    return "\r\n".join(";".join(r) for r in rows).encode("cp1250")


def updates(stamp: str = "20261001093000", ids=None) -> bytes:
    return table([["indicator_id", "snapshot_id", "update_date", "data_from", "data_to"]]
                 + [[s.arad_id, "", stamp, "20030131", "20260831"] for s in SERIES if ids is None or s.arad_id in ids])


def indicators(override: dict | None = None) -> bytes:
    rows = [["indicator_id", "indicator_name", "frequency_code", "frequency_name", "unit_mult_code",
             "unit_mult_name", "unit"]]
    for s in SERIES:
        row = [s.arad_id, f"{s.name} (ČNB)", "M", "Monthly", "6" if s.kind == "volume" else "0",
               "millions" if s.kind == "volume" else "units", "Kč" if s.kind == "volume" else "%"]
        if override and s.arad_id in override:
            row = override[s.arad_id](row)
            if row is None:
                continue
        rows.append(row)
    return table(rows)


def months(n: int, start=(2025, 1)) -> list[str]:
    y, mo = start
    out = []
    for _ in range(n):
        last = (date(y + (mo == 12), mo % 12 + 1, 1) - date.resolution).day
        out.append(f"{y}{mo:02d}{last:02d}")
        y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
    return out


def data(values: dict[str, list[str]], periods: list[str]) -> bytes:
    rows = [["indicator_id", "snapshot_id", "period", "value"]]
    for code, vals in values.items():
        rows += [[code, "", p, v] for p, v in zip(periods, vals, strict=True)]
    return table(rows)


PERIODS = months(20)  # Jan 2025 .. Aug 2026


def full_data() -> bytes:
    pure = [str(20000 + 500 * i) for i in range(20)]
    refi = ["3000"] * 20
    other = ["2000"] * 20
    total = [str(int(a) + int(b) + int(c)) for a, b, c in zip(pure, refi, other, strict=True)]
    vals = {"SMIRNOOBUVMOBJ305CZK011111": total, "SMIRNOOBUVMOBJ305CZK013111": pure,
            "SMIRNOOBUVMOBJ305CZK012111": refi, "SMIRNOOBUVMOBJ305CZK014111": other,
            "SMIRNOOBUVMIRS305CZK011111": [f"{4.5 + i * 0.02:.2f}" for i in range(20)],
            "SMIRNOOBUVMIRS305CZK013111": [f"{4.6 + i * 0.02:.2f}" for i in range(20)]}
    return data(vals, PERIODS)


class Mock:
    def __init__(self, routes):
        self.routes, self.requests = routes, []

    def client(self) -> httpx.Client:
        def h(req: httpx.Request) -> httpx.Response:
            self.requests.append(req)
            for path, resp in self.routes.items():
                if req.url.path.endswith(path):
                    return resp(req) if callable(resp) else httpx.Response(200, content=resp)
            return httpx.Response(404)
        return httpx.Client(transport=httpx.MockTransport(h))


def provider(routes, **kw) -> tuple[ARADProvider, Mock]:
    mock = Mock(routes)
    p = ARADProvider(KEY, client=mock.client(), **kw)
    p.limiter.min_interval = 0
    return p, mock


def ok_routes():
    return {"/updates": updates(), "/indicators": indicators(), "/data": full_data()}


# ---------------------------------------------------------------- parsing and normalisation

def test_table_parsing_dates_numbers_and_encoding():
    rows = parse_table(table([["indicator_id", "indicator_name"], ["X", "Úvěry na bydlení, objem (mil. Kč)"]]))
    assert rows == [{"indicator_id": "X", "indicator_name": "Úvěry na bydlení, objem (mil. Kč)"}]
    assert parse_period("20260831") == date(2026, 8, 1) and parse_period("20240229") == date(2024, 2, 1)
    assert parse_number("1234.5") == 1234.5 and parse_number("1234,5") == 1234.5
    assert parse_number("") is None and parse_number("NULL") is None  # missing, never zero
    with pytest.raises(ProviderError):
        parse_table(b'{"code": 400}')


def test_successful_fetch_sends_the_key_and_normalises_series():
    p, mock = provider(ok_routes())
    b = p.fetch()
    assert [r.url.path.rsplit("/", 1)[-1] for r in mock.requests] == ["updates", "indicators", "data"]
    data_req = mock.requests[2]
    assert data_req.url.params["api_key"] == KEY and data_req.url.params["decimal_separator"] == "point"
    assert data_req.url.params["period_sort"] == "asc"
    assert {i.id for i in b.indicators} == {s.id for s in SERIES}
    vol = next(i for i in b.indicators if i.id == "CZ_HL_PURE_VOL")
    assert vol.unit == "Kč millions" and vol.frequency == "M" and vol.category == "housing_finance"
    assert next(i for i in b.indicators if i.id == "CZ_HL_NEW_RATE").unit == "%"
    pure = sorted((o.period, o.value) for o in b.observations if o.indicator_id == "CZ_HL_PURE_VOL")
    assert pure[0] == (date(2025, 1, 1), 20000.0) and pure[-1] == (date(2026, 8, 1), 29500.0)
    meta = {r.indicator_id: r for r in b.series_meta}
    assert meta["CZ_HL_PURE_VOL"].official_name.endswith("(ČNB)") and meta["CZ_HL_PURE_VOL"].status == "ok"
    assert meta["CZ_HL_PURE_VOL"].update_date == datetime(2026, 10, 1, 9, 30)
    assert meta["CZ_HL_PURE_VOL"].data_to == date(2026, 8, 1)


def test_missing_observations_are_left_empty():
    vals = {s.arad_id: ["100"] * 3 for s in SERIES}
    vals["SMIRNOOBUVMOBJ305CZK013111"] = ["100", "", "120"]
    p, _ = provider({"/updates": updates(), "/indicators": indicators(), "/data": data(vals, months(3))})
    b = p.fetch()
    pure = sorted(o.period for o in b.observations if o.indicator_id == "CZ_HL_PURE_VOL")
    assert pure == [date(2025, 1, 1), date(2025, 3, 1)]
    assert any("1 period(s) without a value" in n for n in b.notes)


# ---------------------------------------------------------------- incompatible or missing series

def test_incompatible_or_missing_series_are_excluded_never_substituted():
    override = {
        "SMIRNOOBUVMOBJ305CZK012111": lambda r: [*r[:2], "Q", "Quarterly", *r[4:]],  # wrong frequency
        "SMIRNOOBUVMIRS305CZK013111": lambda r: [*r[:6], "Kč"],  # a rate published in CZK?
        "SMIRNOOBUVMOBJ305CZK014111": lambda r: None,  # not in ARAD
    }
    p, mock = provider({"/updates": updates(), "/indicators": indicators(override), "/data": full_data()})
    b = p.fetch()
    meta = {r.indicator_id: r for r in b.series_meta}
    assert meta["CZ_HL_REFI_VOL"].status == "incompatible" and "frequency Q" in meta["CZ_HL_REFI_VOL"].notes
    assert meta["CZ_HL_PURE_RATE"].status == "incompatible"
    assert meta["CZ_HL_OTHER_VOL"].status == "unavailable"
    got = {o.indicator_id for o in b.observations}
    assert got == {"CZ_HL_NEW_VOL", "CZ_HL_PURE_VOL", "CZ_HL_NEW_RATE"}
    requested = mock.requests[2].url.params["indicator_id_list"].split(",")
    assert "SMIRNOOBUVMOBJ305CZK012111" not in requested  # data is not even downloaded for them


def test_series_missing_from_updates_is_unavailable():
    present = {s.arad_id for s in SERIES} - {"SMIRNOOBUVMOBJ305CZK012111"}
    p, _ = provider({"/updates": updates(ids=present), "/indicators": indicators(), "/data": full_data()})
    meta = {r.indicator_id: r for r in p.fetch().series_meta}
    assert meta["CZ_HL_REFI_VOL"].status == "unavailable"


# ---------------------------------------------------------------- errors never leak the key

@pytest.mark.parametrize("resp, expect", [
    (httpx.Response(400, json={"code": 400, "message": {"cs": "Hodnota pro parametr api_key není registrována",
                                                        "en": "The value for parameter api_key is not registered."}}),
     "API key was rejected"),
    (httpx.Response(403), "account temporarily locked"),
    (httpx.Response(429), "too many requests"),
    (httpx.Response(503), "HTTP 503"),
])
def test_provider_errors_are_classified_without_the_key(resp, expect):
    p, _ = provider({"/updates": lambda req: resp})
    with pytest.raises(ProviderError) as exc:
        p.fetch()
    assert expect in str(exc.value) and KEY not in str(exc.value)


def test_timeouts_do_not_leak_the_key(caplog):
    def boom(req):
        raise httpx.ConnectTimeout(f"timed out connecting to {req.url}", request=req)
    p, _ = provider({"/updates": boom})
    with caplog.at_level(logging.DEBUG), pytest.raises(ProviderError) as exc:
        p.fetch()
    assert "timed out" in str(exc.value) and KEY not in str(exc.value) and KEY not in caplog.text


def test_failed_run_is_logged_without_the_key(tmp_path):
    s = fresh_session(tmp_path)
    p, _ = provider({"/updates": lambda req: httpx.Response(500, text="oops")})
    run = run_provider(s, p, date(2026, 10, 25))
    assert run.status == "failed" and KEY not in (run.message or "")
    assert KEY not in (s.get(m.DataSource, "cnb_arad").last_error or "")


# ---------------------------------------------------------------- caching: download only what changed

def test_unchanged_series_cost_one_request_and_newer_updates_refetch(tmp_path):
    s = fresh_session(tmp_path)
    settings = Settings(cnb_arad_api_key=KEY)
    p, mock = provider(ok_routes())
    assert run_provider(s, p, date(2026, 10, 25)).status == "ok"
    assert len(mock.requests) == 3

    again = arad_provider(s, settings)  # built from what is stored, as the refresh loop does
    mock2 = Mock(ok_routes())
    again.client, again.limiter.min_interval = mock2.client(), 0
    run = run_provider(s, again, date(2026, 10, 26))
    assert run.status in ("ok", "partial") and len(mock2.requests) == 1  # /updates only
    assert s.query(m.IndicatorObservation).filter_by(indicator_id="CZ_HL_PURE_VOL").count() == 20

    newer = arad_provider(s, settings)
    mock3 = Mock({**ok_routes(), "/updates": updates("20261101093000")})
    newer.client, newer.limiter.min_interval = mock3.client(), 0
    run_provider(s, newer, date(2026, 11, 2))
    assert len(mock3.requests) == 3


# ---------------------------------------------------------------- derived figures

def test_month_on_month_year_on_year_and_rolling_figures():
    s = [(date(2025, 1, 1), 100.0), (date(2025, 2, 1), 110.0), (date(2025, 3, 1), 0.0), (date(2025, 4, 1), 50.0),
         (date(2025, 6, 1), 60.0), (date(2026, 1, 1), 150.0)]
    mom = {x["period"]: x["value"] for x in hf.change(s, 1)}
    assert mom["2025-02-01"] == 0.1 and mom["2025-01-01"] is None
    assert mom["2025-04-01"] is None  # previous month is zero: no percentage
    assert mom["2025-06-01"] is None  # May is missing: no change across the gap
    assert {x["period"]: x["value"] for x in hf.change(s, 12)}["2026-01-01"] == 0.5
    avg = {x["period"]: x["value"] for x in hf.rolling(s, 3)}
    assert avg["2025-03-01"] == 70.0 and avg["2025-06-01"] is None  # needs three consecutive months
    assert hf.quarterly_totals(s) == [(date(2025, 1, 1), 210.0)]  # Q2 lacks May
    assert hf.rebase([(date(2025, 1, 1), 50.0), (date(2025, 4, 1), 75.0)], date(2025, 1, 1))[1]["value"] == 150.0


def test_overview_attribution_composition_and_comparison(tmp_path):
    s = fresh_session(tmp_path)
    p, _ = provider(ok_routes())
    run_provider(s, p, date(2026, 10, 25))
    for i, q in enumerate([date(2025, 1, 1), date(2025, 4, 1), date(2025, 7, 1), date(2025, 10, 1)]):
        s.add(m.ReSeries(region_id="CZ", metric="flat_index", period=q, value=200.0 + i * 5, source_id="cnb_arad"))
    s.commit()
    o = hf.overview(s, Settings(cnb_arad_api_key=KEY))
    assert o["source"]["citation"] == "Source: ČNB ARAD" and o["source"]["url"].startswith("https://www.cnb.cz/arad")
    assert "calculated here" in o["source"]["transformations"]
    pure = next(x for x in o["series"] if x["id"] == "CZ_HL_PURE_VOL")
    assert pure["arad_id"] == "SMIRNOOBUVMOBJ305CZK013111" and pure["provenance"]["source_name"] == "ČNB ARAD"
    assert pure["latest"] == {"period": "2026-08-01", "value": 29500.0}
    assert pure["derived"]["latest"]["mom"] == round(29500 / 29000 - 1, 5)
    assert pure["derived"]["latest"]["yoy"] == round(29500 / 23500 - 1, 5)
    assert pure["derived"]["latest"]["avg3m"] == 29000.0
    rate = next(x for x in o["series"] if x["id"] == "CZ_HL_NEW_RATE")
    assert rate["unit"] == "%" and rate["derived"]["latest"]["change_1y_pp"] == 0.24
    comp = o["composition"]
    assert comp["available"] and abs(sum(x["share"] for x in comp["shares"]) - 1) < 1e-3
    cmp = o["comparison"]
    assert cmp["available"] and cmp["base"] == "2025-01-01"
    assert [x["id"] for x in cmp["series"]] == ["lending", "flat_index"]
    assert all(x["points"][0]["value"] == 100.0 for x in cmp["series"]) and "does not show" in cmp["note"]
    assert {u["indicator"] for u in o["unavailable"]} == {"Number of new housing loans", "Average loan size"}


def test_components_that_do_not_add_up_are_not_shown_as_shares(tmp_path):
    s = fresh_session(tmp_path)
    vals = {sp.arad_id: ["100"] * 3 for sp in SERIES}
    vals["SMIRNOOBUVMOBJ305CZK011111"] = ["500"] * 3  # total != 100 + 100 + 100
    p, _ = provider({"/updates": updates(), "/indicators": indicators(), "/data": data(vals, months(3))})
    run_provider(s, p, date(2026, 10, 25))
    comp = hf.overview(s, Settings(cnb_arad_api_key=KEY))["composition"]
    assert comp["available"] is False and "do not add up" in comp["note"]


def test_api_endpoint_works_without_a_key_and_never_returns_one(client):
    app.dependency_overrides[get_settings] = lambda: Settings(cnb_arad_api_key="")
    try:
        body = TestClient(app).get("/api/real-estate/housing-finance").json()
        assert body["configured"] is False and body["source"]["citation"] == "Source: ČNB ARAD"
        assert {x["id"] for x in body["series"]} == {s.id for s in SERIES}
    finally:
        app.dependency_overrides.pop(get_settings, None)
    app.dependency_overrides[get_settings] = lambda: Settings(cnb_arad_api_key=KEY)
    try:
        assert KEY not in TestClient(app).get("/api/real-estate/housing-finance").text
    finally:
        app.dependency_overrides.pop(get_settings, None)
