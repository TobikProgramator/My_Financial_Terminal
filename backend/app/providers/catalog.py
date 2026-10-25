"""Reference catalogue: names, descriptions and classification of the instruments and indicators that an
enabled real source covers. No prices, no observations, no figures.

In real-data mode (the default) this replaces the simulated dataset as the source of *metadata*. Profile
fields that are numbers about a company, fund or coin (shares, EPS, AUM, supply...) are dropped. Real
providers supply them, or they stay empty.
"""

from __future__ import annotations

from app.providers.base import InstrumentRecord, Provider, ProviderBundle, SourceInfo
from app.providers.demo.catalog import SPECS
from app.providers.demo.macro import INDICATORS

CATALOG_SOURCE = SourceInfo(
    id="catalog",
    name="Reference catalogue (names and descriptions)",
    kind="reference",
    is_demo=False,
    freshness="periodic",
    license_note="Instrument and indicator descriptions only; carries no market data.",
)

# figures that must come from a real source or not be shown at all
NUMERIC_PROFILE_KEYS = {"shares_out_bn", "eps_ttm", "dps", "revenue_ttm_bn", "revenue_growth", "net_margin",
                        "next_earnings", "employees", "hq", "aum_bn", "circulating_supply_m", "ratio"}


class CatalogProvider(Provider):
    source = CATALOG_SOURCE

    def __init__(self, instrument_ids: set[str], indicator_ids: set[str]):
        self.instrument_ids, self.indicator_ids = instrument_ids, indicator_ids

    def fetch(self) -> ProviderBundle:
        return ProviderBundle(
            instruments=[
                InstrumentRecord(
                    id=s.id, symbol=s.symbol or s.id, name=s.name, asset_class=s.asset_class, currency=s.currency,
                    region=s.region, quote_type=s.quote_type, exchange=s.exchange, country=s.country,
                    sector=s.sector, description=s.description, calendar=s.calendar,
                    profile={k: v for k, v in s.profile.items() if k not in NUMERIC_PROFILE_KEYS}, tags=list(s.tags),
                )
                for s in SPECS if s.id in self.instrument_ids
            ],
            indicators=[i for i in INDICATORS if i.id in self.indicator_ids],
        )
