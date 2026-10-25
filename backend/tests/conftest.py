import os
import tempfile
from pathlib import Path

import pytest

# Point the app at a throwaway database *before* app modules are imported.
# Default: temporary SQLite file. Set TEST_DATABASE_URL to run the suite against PostgreSQL.
_tmp = Path(tempfile.mkdtemp()) / "test.db"
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{_tmp}")
# The suite never touches the network: real providers are exercised with recorded fixtures.
for flag in ("ENABLE_CNB_FX", "ENABLE_ECB", "ENABLE_TREASURY", "ENABLE_COINGECKO", "ENABLE_EUROSTAT", "ENABLE_FRED",
             "ENABLE_LICENSED_INDICES", "ENABLE_CNB_RATES", "ENABLE_BUNDESBANK", "ENABLE_CZSO", "ENABLE_PRESS",
             "ENABLE_PSE", "ENABLE_SEC"):
    os.environ[flag] = "false"
os.environ["DEMO_DATA"] = "true"  # deterministic offline dataset for the suite; the app itself runs real-only
# provider credentials in backend/.env must never be used by the suite
for key in ("ALPHA_VANTAGE_API_KEY", "TWELVE_DATA_API_KEY", "FINNHUB_API_KEY", "CNB_ARAD_API_KEY",
            "REALITNI_PES_API_TOKEN"):
    os.environ[key] = ""


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:  # lifespan runs migrations + demo seed
        yield c


@pytest.fixture()
def session(client):
    from app.db import SessionLocal

    with SessionLocal() as s:
        yield s
