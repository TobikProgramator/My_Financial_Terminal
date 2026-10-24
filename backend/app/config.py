from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str = f"sqlite:///{BACKEND_DIR / 'data' / 'fi.db'}"
    auto_migrate: bool = True
    auto_seed: bool = True
    # Real data providers. All of these are public sources that need no API key, so they are on by
    # default; each one replaces the simulated series it covers only after a successful, validated fetch.
    enable_cnb_fx: bool = True
    enable_ecb: bool = True
    enable_treasury: bool = True
    enable_coingecko: bool = True
    enable_eurostat: bool = True
    history_years: int = 5
    # Re-fetch real sources on start-up when their last successful run is older than this.
    refresh_after_hours: float = 12.0
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    http_timeout_seconds: float = 10.0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
