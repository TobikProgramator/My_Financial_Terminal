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
    # Simulated demonstration dataset. Off: the app shows real data only (simulated rows are purged on start).
    # The automated tests turn it on for a deterministic, offline dataset.
    demo_data: bool = False
    # Real data providers. All of these are public sources that need no API key, so they are on by
    # default; each one replaces the simulated series it covers only after a successful, validated fetch.
    enable_cnb_fx: bool = True
    enable_ecb: bool = True
    enable_treasury: bool = True
    enable_coingecko: bool = True
    enable_eurostat: bool = True
    enable_fred: bool = True  # US macro (BLS/BEA/Fed) and EIA energy prices, public domain
    enable_cnb_rates: bool = True
    enable_bundesbank: bool = True
    enable_czso: bool = True
    enable_press: bool = True  # ECB / Fed / CNB press-release RSS
    enable_pse: bool = True  # Prague Stock Exchange price list: free and freely disseminable
    # Index levels (S&P 500, Dow, Nasdaq-100 via FRED; Euro Stoxx 50 and DAX from STOXX; Nikkei 225 from
    # Nikkei) are copyrighted by the index owners: personal, local use only. Off by default.
    enable_licensed_indices: bool = False
    # Stocks/ETFs and fundamentals need a (free) key: https://www.alphavantage.co/support/#api-key
    enable_sec: bool = True  # SEC EDGAR fundamentals for US stocks with real prices (no key)
    alpha_vantage_api_key: str = ""
    # Stock/ETF prices, refreshed daily (free key, 800 requests/day): https://twelvedata.com/pricing.
    # With this set, Alpha Vantage is used only for company fundamentals.
    twelve_data_api_key: str = ""
    alpha_vantage_daily_limit: int = 25
    # Finnhub market and company news (https://finnhub.io): personal-use plans; key sent as X-Finnhub-Token header.
    finnhub_api_key: str = ""
    finnhub_retention_days: int = 14
    # News sources are polled this often while the API runs (official feeds and Finnhub); 0 turns it off.
    news_refresh_minutes: float = 15.0
    # ČNB ARAD time series (new housing loans): free key from an ARAD account. Sent as the api_key query
    # parameter (the only method ARAD documents) and redacted from every log and error.
    cnb_arad_api_key: str = ""
    # Czech property listings (asking prices), on demand only: https://realitni-pes.cz/docs/api. Server-side.
    realitni_pes_api_token: str = ""
    realitni_pes_base_url: str = "https://api.realitni-pes.cz"
    realitni_pes_timeout_seconds: float = 15.0
    # A cached search/detail is reused for this long before a new upstream request is made for it.
    realitni_pes_search_ttl_hours: float = 24.0
    realitni_pes_detail_ttl_hours: float = 72.0
    # Cached results older than this are labelled STALE.
    realitni_pes_stale_after_hours: float = 72.0
    # Keep this many requests of the monthly quota unspent: uncached requests stop at this level.
    realitni_pes_reserve_requests: int = 1
    history_years: int = 5
    # Re-fetch real sources on start-up when their last successful run is older than this.
    refresh_after_hours: float = 12.0
    # How often the running API checks for stale sources (0 disables the loop).
    refresh_interval_minutes: float = 60.0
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
