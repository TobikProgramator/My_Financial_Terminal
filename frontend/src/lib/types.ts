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
  /** Simulated event whose indicator now comes from a real source: its simulated values are withheld. */
  values_withheld?: boolean;
  /** Close-to-close move of related instruments on the release day (context, not cause). */
  market_reaction?: { id: string; change: number | null; quote_type: QuoteType; date: string; source_id: string }[];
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
  /** Days since `as_of`, and whether that is older than end-of-day data may be. */
  as_of_age_days?: number | null;
  as_of_stale?: boolean;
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
  native_currency?: string;
  source_id?: string;
  source_name?: string | null;
  is_demo?: boolean;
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

/** Latest real-estate figures for a region or for Czechia. Prices and wages are annual, the index quarterly. */
export interface RegionMetrics {
  flat_price_m2: number | null;
  flat_price_change_1y: number | null;
  house_price_m2: number | null;
  house_price_change_1y: number | null;
  price_year: number | null;
  flat_index: number | null;
  flat_index_period: string | null;
  flat_index_change_1y: number | null;
  flat_index_change_5y: number | null;
  wage: number | null;
  wage_year: number | null;
  price_to_income: number | null;
  price_to_income_year: number | null;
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
  spark: number[];
}

export interface PeriodValue { period: string; value: number }

export interface RealEstateOverview {
  national: RegionMetrics | null;
  hpi: { value: number; period: string; change_1y: number | null; change_5y: number | null; history: PeriodValue[];
         provenance: Provenance | null } | null;
  assumptions: { reference_flat_m2: number; wage_basis: string };
  regions: RegionRow[];
  provenance: Provenance | null;
  hpi_comparison: { geo: string; name: string; value: number; period: string; change_1y: number | null;
                    change_5y: number | null; history: PeriodValue[]; provenance: Provenance | null }[];
  mortgage_rate: { value: number; period: string; name: string; description: string | null; history: PeriodValue[];
                   provenance: Provenance } | null;
  gaps: { metric: string; real_source: string }[];
}

/* ---- Property listings (Realitní pes, asking prices; through the backend only) ---- */

export type FreshnessState = "current" | "cached" | "stale";

export interface ListingFreshness {
  state: FreshnessState;
  retrieved_at: string;
  age_hours: number;
  provider: string;
  provider_id: string;
  warning?: { code: string; message: string };
}

export interface Listing {
  id: string;
  title: string | null;
  offer_type: string | null;
  type: string | null;
  subtype: string | null;
  arrangement: string | null;
  price_total: number | null;
  price_note: string | null;
  living_area: number | null;
  land_area: number | null;
  /** CZK per m² for a sale; CZK per m² per month for a rent. */
  price_per_m2: number | null;
  floor: number | null;
  floor_count: number | null;
  city: string | null;
  district: string | null;
  neighborhood: string | null;
  region: string | null;
  street: string | null;
  address: string | null;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
  property_state: string | null;
  ownership: string | null;
  building_type: string | null;
  equipment: string | null;
  energy_class: string | null;
  heating_source: string | null;
  features: string[];
  first_seen_at: string;
  last_changed_at: string;
  is_live: boolean;
}

export interface ListingDetail extends Listing {
  description: string | null;
  portal_links: { site_id: string; url: string | null; is_live: boolean; first_seen_at: string }[];
  price_history: { site_id: string; points: { at: string; price: number }[] }[];
}

export interface Quartiles { p25: number; median: number; p75: number; min: number; max: number }

export interface SampleStats {
  listings: number;
  with_price: number;
  with_area: number;
  with_price_per_m2: number;
  price: Quartiles | null;
  price_per_m2: Quartiles | null;
  living_area: Quartiles | null;
  min_sample: number;
  scope: string;
}

export type ListingQuery = Record<string, string>;

export interface ListingSearch {
  items: Listing[];
  pagination: { has_more: boolean; next_cursor: string | null; count: number; limit: number | null };
  query: ListingQuery;
  page_cursor: string | null;
  stats: SampleStats;
  freshness: ListingFreshness;
}

export interface ListingProviderStatus {
  provider: string;
  name: string;
  configured: boolean;
  state: "ok" | "unknown" | "not_configured" | "unauthorized" | "quota_exceeded" | "unavailable" | "malformed";
  last_success_at: string | null;
  last_error: string | null;
  last_error_code: string | null;
  last_error_at: string | null;
  quota: { limit: number | null; remaining: number | null; resets_at: string | null; observed_at: string | null;
           reserve: number };
  plan: { name: string; history_months: number | null } | null;
  checked_at: string | null;
  requests_this_month: number;
  cache: { search_ttl_hours: number; detail_ttl_hours: number; stale_after_hours: number };
  tested?: boolean;
  note?: string;
}

export interface RentalAnalysis {
  rent: ListingSearch;
  sale: ListingSearch;
  estimate: { gross_yield_pct: number | null; rent_per_m2_median: number; sale_price_per_m2_median: number;
              rent_sample: number; sale_sample: number; method: string } | null;
  by_layout: { arrangement: string; listings: number; median_rent: number | null }[];
  min_sample: number;
}

export interface SavedProperty {
  id: number;
  offer_id: string;
  offer_type: string | null;
  title: string | null;
  location: string | null;
  price_total: number | null;
  living_area: number | null;
  note: string;
  saved_at: string | null;
}

export interface RegionDetail {
  id: string;
  name: string;
  name_local: string;
  capital_city: string;
  nuts_code: string | null;
  population: number | null;
  latest: RegionMetrics;
  flat_price_history: PeriodValue[];
  house_price_history: PeriodValue[];
  index_history: PeriodValue[];
  national_index_history: PeriodValue[];
  wage_history: PeriodValue[];
  price_to_income_history: PeriodValue[];
  provenance: Provenance | null;
}

export interface Meta {
  /** demo: all simulated; mixed: some series real; real: no simulated series in use. */
  mode: "demo" | "mixed" | "real";
  demo_data?: boolean;
  /** Sections that have data to show; the UI hides the others. */
  features?: { real_estate: boolean; calendar_events: boolean; news: boolean };
  real_sources: string[];
  provider_errors: { source_id: string; name: string; error: string }[];
  coverage: { source_id: string; name: string; enabled: boolean; setting: string; needs_key?: boolean; instruments: string[];
              indicators: string[] }[];
  /** The date at least half the latest closes have reached, not the newest close of any one series. */
  as_of: string | null;
  as_of_age_days?: number | null;
  as_of_stale?: boolean;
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

/* ---- Housing finance (ČNB ARAD) ---- */

export interface HFPoint { period: string; value: number | null }

export interface HFSeries {
  id: string;
  arad_id: string;
  kind: "volume" | "rate";
  business: "all" | "pure_new" | "refinancing" | "other_new";
  name: string;
  definition: string;
  official_name: string | null;
  unit: string | null;
  unit_published: string | null;
  frequency: string;
  status: "ok" | "unavailable" | "incompatible" | "pending";
  notes: string | null;
  update_date: string | null;
  data_from: string | null;
  data_to: string | null;
  retrieved_at: string | null;
  history: PeriodValue[];
  latest: PeriodValue | null;
  provenance: Provenance | null;
  derived: {
    mom?: HFPoint[]; yoy?: HFPoint[]; avg3m?: HFPoint[]; sum12m?: HFPoint[];
    latest: { mom?: number | null; yoy?: number | null; avg3m?: number | null; sum12m?: number | null;
              sum12m_yoy?: number | null; change_1y_pp?: number | null; year_ago?: number | null };
  };
}

export interface HousingFinance {
  configured: boolean;
  available: boolean;
  source: { name: string; citation: string; url: string; rules_url: string; retrieved_at: string | null;
            last_error: string | null; transformations: string };
  series: HFSeries[];
  composition: { available: boolean; note?: string; period?: string; total?: number;
                 shares?: { business: string; value: number; share: number }[] };
  comparison: { available: boolean; note: string; base?: string;
                series?: { id: string; label: string; source: string; points: HFPoint[]; yoy: HFPoint[] }[] };
  unavailable: { indicator: string; reason: string }[];
  fallback_rate: { name: string; description: string | null; history: PeriodValue[]; latest: PeriodValue;
                   provenance: Provenance; note: string } | null;
}

/* ---- Live intelligence feed ---- */

export type PubPrecision = "datetime" | "date" | "unknown";
export type SourceState = "current" | "delayed" | "cached" | "unavailable" | "pending" | "not_configured" | "simulated";

export interface NewsSource { id: string; name: string; state: SourceState; last_success_at: string | null; last_error: string | null; kind: string }

export interface Article {
  id: string;
  headline: string;
  summary: string | null;
  publisher: string;
  author: string | null;
  url: string | null;
  published_at: string | null;
  published_precision: PubPrecision;
  updated_at: string | null;
  retrieved_at: string | null;
  first_seen_at: string | null;
  language: string | null;
  topics: string[];
  regions: string[];
  instruments: { id: string; name: string }[];
  indicators: { id: string; name: string }[];
  companies: string[];
  provider: string;
  source_id: string;
  source_tier: "primary" | "established" | "specialist" | "aggregator" | "unrated";
  image_url: string | null;
  role: "primary" | "follow_up" | "commentary" | "copy";
  is_demo: boolean;
  state: { saved: boolean; read: boolean; hidden: boolean; note: string };
}

export interface CoverageItem { id: string; headline: string; publisher: string; url: string | null; published_at: string | null; role: string }

export interface Story extends Article {
  score: number;
  score_parts: Record<string, number>;
  breaking: boolean;
  story: { id: string; size: number; independent_publishers: string[]; coverage: CoverageItem[] };
}

export interface FeedResponse {
  items: Story[];
  total: number;
  offset: number;
  limit: number;
  sort: "relevance" | "time";
  window: { from: string; to: string };
  facets: { topics: [string, number][]; regions: [string, number][]; publishers: [string, number][] };
  sources: NewsSource[];
  last_retrieved_at: string | null;
  generated_at: string;
  ranking: { weights: Record<string, number> };
  topics: Record<string, string>;
  regions: Record<string, string>;
}

export interface ArticleIntelligence {
  method: string;
  what_happened: { text: string; attributed_to: string; basis: "excerpt" | "headline" };
  why_it_matters: { topic: string; label: string; text: string }[];
  assets: { instruments: { id: string; name: string }[]; indicators: { id: string; name: string }[]; companies: string[] };
  watch_next: { upcoming: { id: string; title: string; scheduled_at: string; is_demo: boolean }[];
                latest_releases: { id: string; name: string; value: number; unit: string; period: string; frequency: string }[] };
  verification: { original: { publisher: string; url: string | null; tier: string | null }; independent_publishers: string[];
                  coverage: CoverageItem[] };
  uncertainty: string[];
}

export interface ObservedMove {
  instrument_id: string; name: string; status: "ok" | "unavailable"; text?: string; unit?: "pct" | "bp"; value?: number;
  from?: { date: string; close: number }; to?: { date: string; close: number }; source_id?: string; quote_type?: string;
}

export interface ArticleDetail extends Article {
  intelligence: ArticleIntelligence;
  observed_moves: ObservedMove[];
  legacy: { facts: Fact[]; interpretations: { text: string; attributed_to: string }[]; analysis: { text: string; method: string } | null };
}

export interface Briefing {
  generated_at: string;
  window: { from: string; to: string };
  considered: number;
  method: string;
  sources: NewsSource[];
  items: { id: string; headline: string; publisher: string; url: string | null; published_at: string; published_precision: PubPrecision;
           score: number; theme: string; topics: string[]; what_happened: ArticleIntelligence["what_happened"];
           why_it_matters: ArticleIntelligence["why_it_matters"]; related: ArticleIntelligence["assets"];
           watch_next: ArticleIntelligence["watch_next"]; sources: { publisher: string; url: string | null }[] }[];
}

export interface NewsPrefs { followed_topics: string[]; followed_regions: string[]; default_sort: "relevance" | "time";
                             context_level: "compact" | "standard" | "full"; prioritise_watchlist: boolean }
export interface FeedView { id: number; name: string; filters: Record<string, string | boolean | number> }
export type FeedParams = Record<string, string>;

/** A user drawing on an instrument chart, anchored to (unix time, price in the quote units). */
export type DrawingType =
  | "trend" | "ray" | "extended" | "hline" | "vline" | "channel"
  | "rect" | "ellipse" | "brush"
  | "text" | "callout" | "arrow" | "emoji"
  | "price_range" | "date_range" | "date_price_range";
export interface Anchor { t: number; p: number }
export type Dash = "solid" | "dashed" | "dotted";
export interface DrawingStyle { color: string; width: 1 | 2 | 3 | 4; dash: Dash; fill: number; font_size: number }
export interface Drawing {
  id: string; type: DrawingType; points: Anchor[]; style: DrawingStyle; text: string; emoji: string;
  visible: boolean; locked: boolean;
}
export interface ChartLayout {
  instrument_id: string; drawings: Drawing[]; settings: { drawings_hidden: boolean }; revision: number;
  updated_at: string | null;
}
