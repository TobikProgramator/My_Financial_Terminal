"""Real-data mode: the simulated dataset is purged and never mixed with real data."""

from datetime import date

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from app import models as m
from app.config import Settings
from app.db import Base
from app.ingestion.pipeline import persist, purge_demo, run_provider, seed_user_defaults
from app.providers.base import BarRecord, Provider, ProviderBundle
from app.providers.catalog import CatalogProvider
from app.providers.demo.provider import DemoProvider
from app.providers.treasury import TREASURY_SOURCE


class RealUS10Y(Provider):
    source = TREASURY_SOURCE

    def fetch(self):
        return ProviderBundle(bars=[BarRecord("US10Y", date(2026, 10, 22), 4.95),
                                    BarRecord("US10Y", date(2026, 10, 23), 5.0)])


def fresh_session(tmp_path) -> Session:
    engine = create_engine(f"sqlite:///{tmp_path / 'real.db'}")
    Base.metadata.create_all(engine)
    return Session(engine)


def test_purge_removes_every_simulated_row_and_uncovered_instrument(tmp_path):
    s = fresh_session(tmp_path)
    persist(s, DemoProvider.source, DemoProvider().fetch(), DemoProvider.as_of)
    s.commit()
    seed_user_defaults(s)
    assert run_provider(s, RealUS10Y(), date(2026, 10, 25)).status == "ok"
    settings = Settings(demo_data=False, enable_ecb=True, enable_treasury=True, enable_licensed_indices=False,
                        twelve_data_api_key="", alpha_vantage_api_key="")
    counts = purge_demo(s, settings)
    assert counts["price_bars"] > 0 and counts["news"] > 0 and counts["re_regions"] > 0

    for model in (m.PriceBar, m.IndicatorObservation, m.EconomicEvent, m.NewsItem, m.ReSeries):
        assert s.scalar(select(func.count()).select_from(model).where(model.source_id == "demo")) == 0
    assert s.get(m.DataSource, "demo") is None
    assert s.get(m.Instrument, "US10Y") is not None  # real data kept
    assert s.get(m.Instrument, "XAU") is None  # no real source: removed
    eurusd = s.get(m.Instrument, "EURUSD")  # covered by an enabled source, no data yet: kept, awaiting it
    assert eurusd is not None and eurusd.source_id == "catalog"
    held = set(s.scalars(select(m.WatchlistItem.instrument_id)))
    assert "XAU" not in held and "US10Y" in held  # watchlists follow
    for comp in s.scalars(select(m.SavedComparison)):
        assert all(s.get(m.Instrument, i) for i in comp.instrument_ids)
    nvda = s.get(m.Instrument, "NVDA")
    assert nvda is None or "eps_ttm" not in (nvda.profile or {})


def test_catalog_carries_descriptions_but_no_figures(tmp_path):
    b = CatalogProvider({"NVDA", "BTC"}, {"US_CPI"}).fetch()
    assert {i.id for i in b.instruments} == {"NVDA", "BTC"} and not b.bars and not b.observations
    for i in b.instruments:
        assert not {"eps_ttm", "shares_out_bn", "circulating_supply_m", "aum_bn"} & set(i.profile)
    assert [i.id for i in b.indicators] == ["US_CPI"]
