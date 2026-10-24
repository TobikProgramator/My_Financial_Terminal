export type AssetClass = "index" | "equity" | "etf" | "crypto" | "commodity" | "fx" | "rate";
export type QuoteType = "price" | "yield";
export type Perf = Partial<Record<"1D" | "1W" | "1M" | "3M" | "YTD" | "1Y" | "3Y", number | null>>;

export interface Provenance {
  source_id: string | null;
  source_name: string;
  is_demo: boolean;
  kind: string;
  freshness: string | null;
  license_note?: string | null;
  url?: string | null;
  /** Observation time: the date of the latest data point. */
  as_of: string | null;
  /** Retrieval time: when this source was last successfully ingested. */
  retrieved_at?: string | null;
  last_ingested_at?: string | null;
  update_frequency?: string | null;
  age_days?: number | null;
  /** Live sources only: older than the source's update cadence allows. Simulated data is never "stale". */
  stale?: boolean;
  last_error?: string | null;
  /** Set when a configured real source should supply this series but simulated data is still shown. */
  real_source?: { source_id: string; source_name: string; status: "failed" | "pending"; error: string | null } | null;
}

export interface InstrumentSummary {
  id: string;
  symbol: string;
  name: string;
  asset_class: AssetClass;
  quote_type: QuoteType;
  currency: string;
  region: string;
  country: string | null;
  sector: string | null;
  exchange: string | null;
  tags: string[];
  source_id: string;
  last: number | null;
  prev_close?: number | null;
  as_of: string | null;
  change_1d_abs?: number | null;
  perf: Perf;
  vol_1y: number | null;
  market_cap?: number | null;
  pe_ttm?: number | null;
  dividend_yield?: number | null;
  spark?: (number | null)[];
  data_status: "ok" | "missing";
}

export interface InstrumentDetail extends InstrumentSummary {
  description: string | null;
  calendar: "weekdays" | "daily";
  profile: Record<string, unknown>;
  fundamentals: Record<string, number | null | undefined>;
  provenance: Provenance;
  related: InstrumentSummary[];
  stats: Record<string, number | string | string[] | null | undefined>;
  news: { id: string; headline: string; published_at: string; category: string; source_label: string }[];
  events: { id: string; title: string; scheduled_at: string; kind: string; importance: number; region: string }[];
  notes: { id: number; title: string; body: string; updated_at: string | null }[];
  macro_context: MacroContext[];
}

export interface MacroContext {
  id: string;
  name: string;
  region: string;
  unit: string;
  frequency: "M" | "Q" | "D";
  latest: { period: string; value: number; released_at: string | null } | null;
  change: number | null;
  /** linked: referenced by an item or event that mentions the instrument. region: shares its region only. */
  reason: "linked" | "region";
}

export interface Bar {
  t: string;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number;
  v: number | null;
}

export interface History {
  id: string;
  range: string;
  quote_type: QuoteType;
  currency: string;
  bars: Bar[];
  change: number | null;
  high: number;
  low: number;
  truncated: boolean;
  data_status: string;
  interval?: "D" | "W" | "M";
  overlays?: Record<string, (number | null)[]>;
  first_date?: string;
  /** Ranges the stored history covers; others are not offered. */
  available_ranges?: string[];
  has_ohlc?: boolean;
  has_volume?: boolean;
}

export interface Indicator {
  id: string;
  name: string;
  region: string;
  category: string;
  unit: string;
  frequency: "M" | "Q" | "D";
  description: string | null;
  latest: { period: string; value: number; released_at: string | null } | null;
  previous: { period: string; value: number } | null;
  change: number | null;
  year_ago: { period: string; value: number } | null;
  spark: number[] | null;
  provenance: Provenance;
  history?: { period: string; value: number; released_at: string | null }[];
  events?: CalendarEvent[];
  news?: { id: string; headline: string; published_at: string; category: string }[];
  related_instruments?: { id: string; name: string; mentions: number }[];
}

export interface CalendarEvent {
  id: string;
  scheduled_at: string;
  region: string;
  title: string;
  kind: "data_release" | "rate_decision" | "earnings" | "speech" | "auction";
  importance: number;
  indicator_id: string | null;
  unit: string | null;
  previous: number | null;
  consensus: number | null;
  actual: number | null;
  surprise: number | null;
  status: "released" | "upcoming";
  related_instruments: string[];
  notes: string | null;
  source_id: string;
}

export interface Fact {
  kind: string;
  status: "ok" | "unavailable";
  text: string;
  value?: number;
  unit?: string;
  instrument_id?: string;
  indicator_id?: string;
  event_id?: string;
  region_id?: string;
  source_id?: string;
}

export interface NewsItem {
  id: string;
  headline: string;
  summary: string;
  published_at: string;
  category: string;
  source_label: string;
  url: string | null;
  related_instruments: string[];
  related_indicators: string[];
  related_events: string[];
  provenance: Provenance;
  facts?: Fact[];
  interpretations?: { text: string; attributed_to: string }[];
  analysis?: { text: string; method: string } | null;
  events?: { id: string; title: string; scheduled_at: string; kind: string; actual: number | null;
             consensus: number | null; previous: number | null; unit: string | null }[];
  indicators?: { id: string; name: string; unit: string }[];
}

export interface Anomaly {
  type: "unusual_move" | "high_52w" | "low_52w" | "vol_spike";
  instrument_id: string;
  name: string;
  date: string;
  text: string;
  quote_type: QuoteType;
  zscore?: number;
  change?: number | null;
  value?: number;
  ratio?: number;
  /** Intelligence items that mention the instrument: a pointer to coverage, not an explanation. */
  news_count?: number;
}

export interface Dashboard {
  as_of: string | null;
  snapshot: Record<string, InstrumentSummary[]>;
  cross_asset: InstrumentSummary[];
  breadth: { up: number; down: number; total: number };
  indicators: Indicator[];
  news: NewsItem[];
  events: CalendarEvent[];
  anomalies: Anomaly[];
}

export interface CompareMetric {
  id: string;
  name: string;
  asset_class: AssetClass;
  quote_type: QuoteType;
  currency: string;
  calendar: string;
  filled_points: number;
  first_available: string;
  history_note?: string;
  total_return?: number | null;
  absolute_change?: number | null;
  start_value?: number | null;
  end_value?: number | null;
  annualised_return?: number | null;
  volatility?: number | null;
  max_drawdown?: number | null;
  best_day?: number | null;
  worst_day?: number | null;
  return_to_vol?: number | null;
  change_bp?: number | null;
  range_bp?: number | null;
  volatility_bp?: number | null;
}

export interface Comparison {
  range: string;
  start: string | null;
  end: string | null;
  instruments: InstrumentSummary[];
  dates: string[];
  price_series: Record<string, (number | null)[]>;
  yield_series: Record<string, (number | null)[]>;
  metrics: CompareMetric[];
  correlation: Record<string, Record<string, number | null>>;
  correlation_basis?: string;
  warnings: { code: string; message: string }[];
  /** Aligned price levels (in `currency` when converted), for the absolute-price view. */
  absolute_series?: Record<string, (number | null)[]>;
  currency?: string | null;
  benchmark?: string | null;
  /** Instrument rebased performance divided by the benchmark's, ×100. */
  relative_series?: Record<string, (number | null)[]>;
  rolling_correlation?: Record<string, (number | null)[]>;
  rolling_window?: number;
}

export interface CompareOptions {
  currency?: string;
  benchmark?: string;
  window?: number;
}

export interface Watchlist {
  id: number;
  name: string;
  position: number;
  items: (InstrumentSummary & { added_at: string | null })[];
}

export interface SavedComparison {
  id: number;
  name: string;
  instrument_ids: string[];
  range: string;
  created_at?: string | null;
}

export interface Note {
  id: number;
  title: string;
  body: string;
  instrument_id: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface RegionMetrics {
  period: string;
  price_per_m2: number;
  rent_per_m2: number;
  avg_gross_wage: number;
  gross_yield: number;
  flat_price: number;
  price_to_income: number;
  mortgage_rate: number | null;
  mortgage_payment?: number;
  mortgage_payment_share?: number;
  yield_spread?: number;
}

export interface RegionRow extends RegionMetrics {
  id: string;
  name: string;
  name_local: string;
  capital_city: string;
  nuts_code: string | null;
  population: number | null;
  map_x: number;
  map_y: number;
  price_change_1y: number | null;
  price_change_5y: number | null;
  rent_change_1y: number | null;
  spark: number[];
}

export interface RealEstateOverview {
  as_of_period: string | null;
  national: { price_per_m2: number; rent_per_m2: number; gross_yield: number; avg_gross_wage: number;
              price_to_income: number } | null;
  mortgage_rate: { value: number; period: string; indicator_id: string } | null;
  assumptions: { reference_flat_m2: number; ltv: number; term_years: number; wage_basis: string };
  regions: RegionRow[];
  provenance: Provenance;
  metric_status: { metric: string; status: string; real_source: string }[];
}

export interface RegionDetail {
  id: string;
  name: string;
  name_local: string;
  capital_city: string;
  nuts_code: string | null;
  population: number | null;
  latest: RegionMetrics | null;
  price_change_1y: number | null;
  price_change_5y: number | null;
  rent_change_1y: number | null;
  history: RegionMetrics[];
  mortgage_rate_history: { period: string; value: number }[];
  provenance: Provenance;
}

export interface Meta {
  /** demo: all simulated; mixed: some series real; real: no simulated series in use. */
  mode: "demo" | "mixed" | "real";
  real_sources: string[];
  provider_errors: { source_id: string; name: string; error: string }[];
  coverage: { source_id: string; name: string; enabled: boolean; setting: string; instruments: string[];
              indicators: string[] }[];
  as_of: string | null;
  sources: { id: string; name: string; kind: string; is_demo: boolean; freshness: string; url: string | null;
             license_note: string | null; last_success_at: string | null; last_error: string | null;
             in_use: boolean }[];
  ingestion_runs: { id: number; source_id: string; status: string; records: number; rejected: number;
                    message: string | null; started_at: string }[];
  providers: Record<string, { enabled: boolean; setting?: string; description: string }>;
}

export interface SearchResult {
  type: "instrument" | "indicator" | "region" | "news";
  id: string;
  label: string;
  sub: string;
  href: string;
}

export interface UserProfile {
  id: string;
  email: string;
  email_verified: boolean;
  name: string;
  picture: string | null;
  created_at: string | null;
  last_login_at: string | null;
  provider: "google";
}

export interface UserPreferences {
  display_currency: "CZK" | "EUR" | "USD";
  preferred_region: "Czechia" | "Europe" | "Global";
  default_landing_page: string;
  default_timeframe: "1D" | "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y" | "3Y" | "5Y" | "MAX";
  chart_style: "line" | "area" | "candles" | "bars";
  dashboard_layout: string[];
  updated_at: string | null;
}

export interface AuthConfig {
  google_configured: boolean;
  google_client_id: string | null;
  redirect_uri: string;
  dev_auth_enabled: boolean;
}

export interface AuthMeResponse {
  authenticated: boolean;
  user: UserProfile | null;
  preferences: UserPreferences | null;
}

export interface AccountDetail {
  profile: UserProfile;
  preferences: UserPreferences;
  counts: {
    watchlists: number;
    comparisons: number;
    notes: number;
  };
  provider: {
    name: string;
    type: string;
    email_verified: boolean;
  };
}

export interface UserDataExport {
  version: string;
  exported_at: string;
  user: UserProfile;
  preferences: UserPreferences;
  watchlists: {
    id: number;
    name: string;
    position: number;
    created_at: string | null;
    items: {
      instrument_id: string;
      position: number;
      added_at: string | null;
    }[];
  }[];
  saved_comparisons: {
    id: number;
    name: string;
    instrument_ids: string[];
    range: string;
    created_at: string | null;
  }[];
  research_notes: {
    id: number;
    instrument_id: string | null;
    title: string;
    body: string;
    created_at: string | null;
    updated_at: string | null;
  }[];
}
