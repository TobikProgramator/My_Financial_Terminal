"""Command-line entry points.

    python -m app.cli init      # migrate + seed if empty
    python -m app.cli seed      # (re)ingest all enabled providers
    python -m app.cli reset-user  # restore starter watchlists/notes
    python -m app.cli refresh   # re-fetch enabled real sources (keeps data on failure)
    python -m app.cli purge-demo  # delete all simulated data (done automatically when DEMO_DATA=false)
    python -m app.cli status    # print sources and recent ingestion runs
"""

import sys

from sqlalchemy import select

from app import models as m
from app.config import get_settings
from app.db import SessionLocal
from app.ingestion.pipeline import is_seeded, purge_demo, refresh_real, seed, seed_user_defaults
from app.main import migrate


def main(argv: list[str]) -> int:
    cmd = argv[1] if len(argv) > 1 else "init"
    settings = get_settings()
    if cmd in ("init", "seed"):
        migrate()
        with SessionLocal() as s:
            if cmd == "seed" or not is_seeded(s):
                for run in seed(s, settings):
                    print(f"[{run.source_id}] {run.status}: {run.message}")
            else:
                print("Database already seeded (use `seed` to re-ingest).")
        return 0
    if cmd == "purge-demo":
        migrate()
        with SessionLocal() as s:
            print("removed:", purge_demo(s, settings))
        return 0
    if cmd == "refresh":
        migrate()
        with SessionLocal() as s:
            for run in refresh_real(s, settings):
                print(f"[{run.source_id}] {run.status}: {run.message}")
        return 0
    if cmd == "reset-user":
        with SessionLocal() as s:
            seed_user_defaults(s)
        print("User workspace reset to defaults.")
        return 0
    if cmd == "status":
        with SessionLocal() as s:
            for src in s.scalars(select(m.DataSource)):
                print(f"{src.id:6} {src.kind:9} demo={src.is_demo} last_ok={src.last_success_at} err={src.last_error}")
            for r in s.scalars(select(m.IngestionRun).order_by(m.IngestionRun.id.desc()).limit(5)):
                print(f"  run {r.id} {r.source_id} {r.status} {r.message}")
        return 0
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
