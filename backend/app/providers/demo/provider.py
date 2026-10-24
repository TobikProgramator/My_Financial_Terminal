"""The demo provider: a deterministic, fully offline data source.

It is a provider like any other (same contract, same pipeline), clearly flagged ``is_demo`` so
every record it produces is labelled as simulated all the way to the UI.
"""

from __future__ import annotations

from app.providers.base import InstrumentRecord, Provider, ProviderBundle, SourceInfo
from app.providers.demo import calendar, macro, news, realestate
from app.providers.demo.catalog import SPECS
from app.providers.demo.generator import AS_OF, SimulatedMarket

DEMO_SOURCE = SourceInfo(
    id="demo",
    name="Demo dataset (simulated)",
    kind="demo",
    is_demo=True,
    freshness="eod",
    license_note="Deterministically generated sample data for demonstration only. Not market data, not "
                 "investment advice. Instrument names are used for recognisability only.",
)


class DemoProvider(Provider):
    source = DEMO_SOURCE
    as_of = AS_OF

    def fetch(self) -> ProviderBundle:
        market = SimulatedMarket()
        obs = macro.observations()
        return ProviderBundle(
            instruments=[
                InstrumentRecord(
                    id=s.id, symbol=s.symbol or s.id, name=s.name, asset_class=s.asset_class,
                    currency=s.currency, region=s.region, quote_type=s.quote_type, exchange=s.exchange,
                    country=s.country, sector=s.sector, description=s.description, calendar=s.calendar,
                    profile={k: v for k, v in s.profile.items() if k != "ratio"}, tags=list(s.tags),
                )
                for s in SPECS
            ],
            bars=market.bars(),
            indicators=list(macro.INDICATORS),
            observations=obs,
            events=calendar.events(obs),
            news=news.items(),
            regions=realestate.regions(),
            real_estate=realestate.observations(),
        )
