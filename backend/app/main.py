import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from app.api import auth, charts, listings, market, news, research, system, user
from app.config import get_settings
from app.db import SessionLocal
from app.ingestion.pipeline import has_demo_data, is_seeded, purge_demo, purge_finnhub, refresh_news, refresh_real, seed

log = logging.getLogger("fi")


def migrate() -> None:
    from alembic.config import Config

    from alembic import command
    from app.config import BACKEND_DIR

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", get_settings().database_url)
    command.upgrade(cfg, "head")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.auto_migrate:
        migrate()
    if settings.auto_seed:
        with SessionLocal() as session:
            if not settings.demo_data and has_demo_data(session):
                log.info("Real-data mode: removing the simulated dataset %s", purge_demo(session, settings))
            if not settings.finnhub_api_key and (n := purge_finnhub(session)):
                log.info("No Finnhub key: deleted %d stored Finnhub articles, as its terms require", n)
            if not is_seeded(session):
                log.info("Empty database - seeding demo dataset and real sources")
                seed(session, settings)
            else:
                # Refresh real sources that are older than REFRESH_AFTER_HOURS without blocking start-up.
                threading.Thread(target=_refresh_in_background, args=(settings,), daemon=True).start()
    stop = threading.Event()
    if settings.refresh_interval_minutes > 0:
        threading.Thread(target=_refresh_loop, args=(settings, stop), daemon=True).start()
    if settings.news_refresh_minutes > 0:
        threading.Thread(target=_news_loop, args=(settings, stop), daemon=True).start()
    yield
    stop.set()


def _refresh_in_background(settings) -> None:
    try:
        with SessionLocal() as session:
            for run in refresh_real(session, settings, only_stale=True):
                log.info("refresh %s: %s %s", run.source_id, run.status, run.message)
    except Exception:  # never let a background refresh take the API down
        log.exception("background refresh failed")


def _refresh_loop(settings, stop: threading.Event) -> None:
    """While the API runs, re-check every REFRESH_INTERVAL_MINUTES and refresh sources older than
    REFRESH_AFTER_HOURS, so end-of-day data appears without a restart or a manual refresh."""
    while not stop.wait(settings.refresh_interval_minutes * 60):
        _refresh_in_background(settings)


def _news_loop(settings, stop: threading.Event) -> None:
    """News sources are polled more often than market data: every NEWS_REFRESH_MINUTES, stale ones only."""
    while not stop.wait(settings.news_refresh_minutes * 60):
        try:
            with SessionLocal() as session:
                for run in refresh_news(session, settings):
                    log.info("news %s: %s %s", run.source_id, run.status, run.message)
        except Exception:  # never let a background refresh take the API down
            log.exception("news refresh failed")


app = FastAPI(title="Financial Intelligence Platform API", version="0.1.0", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origin_list, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for r in (system.router, market.router, research.router, news.router, listings.router, user.router, charts.router,
          auth.router):
    app.include_router(r, prefix="/api")


@app.exception_handler(Exception)
async def unhandled(_request: Request, exc: Exception):  # pragma: no cover - safety net
    log.exception("Unhandled error", exc_info=exc)
    return JSONResponse(status_code=500, content={"detail": "Internal error - see server log."})
