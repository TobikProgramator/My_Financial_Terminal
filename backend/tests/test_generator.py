import numpy as np

from app.providers.demo.catalog import SPECS
from app.providers.demo.generator import AS_OF, SimulatedMarket
from app.providers.demo.provider import DemoProvider


def test_dataset_is_deterministic():
    a, b = SimulatedMarket(), SimulatedMarket()
    for k in a.closes:
        assert np.array_equal(a.closes[k][1], b.closes[k][1]), k


def test_paths_are_pinned_to_catalog_endpoints():
    market = SimulatedMarket()
    for spec in SPECS:
        if spec.tracks or spec.derived:
            continue
        days, closes = market.closes[spec.id]
        assert days[-1] <= AS_OF
        assert closes[0] == np.float64(closes[0])
        assert abs(closes[0] - spec.start) < 1e-6 * max(1, abs(spec.start))
        assert abs(closes[-1] - spec.end) < 1e-6 * max(1, abs(spec.end))


def test_cross_rate_is_internally_consistent():
    market = SimulatedMarket()
    _, usdczk = market.closes["USDCZK"]
    _, eurczk = market.closes["EURCZK"]
    _, eurusd = market.closes["EURUSD"]
    assert np.allclose(usdczk, eurczk / eurusd)


def test_factor_structure_produces_plausible_correlations():
    market = SimulatedMarket()

    def r(k):
        return np.diff(np.log(market.closes[k][1]))

    assert np.corrcoef(r("NVDA"), r("NDX"))[0, 1] > 0.5
    tlt = r("TLT")
    dy = np.diff(market.closes["US10Y"][1])
    assert np.corrcoef(tlt, dy)[0, 1] < -0.8  # long bonds fall when yields rise
    assert abs(np.corrcoef(r("XAU"), r("SPX"))[0, 1]) < 0.3


def test_crypto_trades_seven_days_equities_five():
    market = SimulatedMarket()
    assert any(d.weekday() >= 5 for d in market.closes["BTC"][0])
    assert all(d.weekday() < 5 for d in market.closes["SPX"][0])


def test_provider_bundle_is_complete_and_flagged_demo():
    p = DemoProvider()
    assert p.source.is_demo
    b = p.fetch()
    assert len(b.instruments) == len(SPECS)
    assert b.indicators and b.observations and b.events and b.news and b.regions and b.real_estate
    assert all(n.source_label.endswith("(simulated)") for n in b.news)
