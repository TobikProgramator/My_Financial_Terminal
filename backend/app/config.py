from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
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

    # Google OAuth 2.0 / OpenID Connect credentials
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:5173/auth/callback"
    session_secret_key: str = "dev-secret-key-change-in-production-tsfi-2026"
    session_expire_days: int = 30
    enable_dev_auth: bool = True

    @field_validator("google_client_id", "google_client_secret", "google_redirect_uri", mode="before")
    @classmethod
    def strip_whitespace(cls, v: str | None) -> str:
        return v.strip() if isinstance(v, str) else (v or "")

    @property
    def google_configured(self) -> bool:
        return bool(self.google_client_id.strip() and self.google_client_secret.strip())

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
