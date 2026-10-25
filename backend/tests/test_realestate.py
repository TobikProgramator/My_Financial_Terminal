"""Czech real estate from official statistics (recorded ČSÚ and Eurostat responses)."""

import json
from datetime import date

import pytest

from app import models as m
from app.ingestion.pipeline import run_provider
from app.providers.base import ProviderError
from app.providers.czso import CZSOHousingProvider, jsonstat_cells
from app.providers.eurostat import parse_jsonstat
from app.services import realestate
from tests.test_more_providers import client_for, fx
from tests.test_real_only import fresh_session


def housing_client(**override):
    routes = {"CEN0402T02": fx("czso_re_prices.json"), "CEN0401T02": fx("czso_re_index.json"),
              "WREG0303": fx("czso_re_wages.json")}
    return client_for({**routes, **override})


def test_jsonstat_cells_decode_every_dimension():
    cells = jsonstat_cells(json.loads(fx("czso_re_prices.json")))
    flats_pha_2025 = [v for k, v in cells if k["Uz023h22"] == "CZ010" and k["REPRCENNEM"] == "10602"
                      and k["CasR"] == "2025"]
    assert flats_pha_2025 == [131520.0]


def test_housing_provider_builds_regional_series_and_derived_metrics(tmp_path):
    s = fresh_session(tmp_path)
    run = run_provider(s, CZSOHousingProvider(client=housing_client()), date(2026, 10, 25))
    assert run.status == "ok"
    assert s.get(m.RealEstateRegion, "PHA").source_id == "czso_housing"

    o = realestate.overview(s)
    assert len(o["regions"]) == 14 and o["regions"][0]["id"] == "PHA"  # most expensive first
    pha = o["regions"][0]
    assert pha["flat_price_m2"] == 131520.0 and pha["price_year"] == 2025
    assert pha["flat_price_change_1y"] == round(131520 / 115889 - 1, 5)
    assert pha["price_to_income"] == round(131520 * 70 / (63022.0 * 12), 2) and pha["price_to_income_year"] == 2025
    assert pha["flat_index_period"] == "2025-10-01" and pha["flat_index"] == 294.6
    assert o["national"]["flat_price_m2"] == 72410.0 and o["national"]["house_price_m2"] == 56066.0
    assert o["provenance"]["source_id"] == "czso_housing"
    assert "rent_per_m2" not in pha and "gross_yield" not in pha  # no official regional rents

    d = realestate.region_detail(s, "pha")
    years = [h["period"][:4] for h in d["price_to_income_history"]]
    assert years == ["2019", "2023", "2024", "2025"]  # only years with a wage for the same year
    assert d["index_history"][0]["period"] == "2015-01-01" and len(d["national_index_history"]) == 44


def test_housing_provider_rejects_a_response_without_a_metric():
    p = CZSOHousingProvider(client=housing_client(WREG0303=json.dumps({**json.loads(fx("czso_re_wages.json")),
                                                                        "value": []})))
    with pytest.raises(ProviderError, match="wage"):
        p.fetch()


def test_eurostat_house_price_index_fixture():
    rows = parse_jsonstat(json.loads(fx("eurostat_hpi.json")))
    assert rows[0][0] == date(2015, 1, 1) and rows[-1][0] >= date(2026, 4, 1)
    assert all(v > 0 for _, v in rows)
