import type { CompareOptions,
  AccountDetail, ChartLayout, Drawing, AuthConfig, AuthMeResponse, CalendarEvent, Comparison, Dashboard, History, Indicator,
  InstrumentDetail, InstrumentSummary, ListingDetail, ListingFreshness, ListingProviderStatus, ListingQuery, ListingSearch,
  Article, ArticleDetail, Briefing, FeedParams, FeedResponse, FeedView, HousingFinance, Meta, NewsPrefs, NewsSource, NewsItem, Note, RealEstateOverview, RegionDetail, RentalAnalysis, SavedComparison, SavedProperty,
  SearchResult, UserDataExport, UserPreferences, UserProfile, Watchlist,
} from "./types";

export class ApiError extends Error {
  status: number;
  /** Machine-readable reason when the API sends one (e.g. "quota_exceeded", "invalid_query"). */
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "The API server is not reachable. Start the backend (see README) and retry.");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON error body (e.g. proxy error page) */
  }
  if (!res.ok) {
    const detail = (body as { detail?: unknown } | null)?.detail;
    const structured = detail && typeof detail === "object" && "message" in detail
      ? detail as { message: string; code?: string } : null;
    const msg = typeof detail === "string" ? detail
      : structured ? structured.message
      : res.status >= 500 && !body ? "The API server is not reachable. Start the backend (see README) and retry."
      : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, structured?.code);
  }
  return body as T;
}

const json = (b: unknown) => JSON.stringify(b);

export const api = {
  meta: () => request<Meta>("/meta"),
  refresh: () => request<{ runs: { source_id: string; status: string; records: number; message: string | null }[] }>(
    "/refresh", { method: "POST" }),
  dashboard: () => request<Dashboard>("/dashboard"),
  instruments: (p: { q?: string; asset_class?: string; region?: string; sort?: string; order?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]);
    return request<{ items: InstrumentSummary[]; asset_classes: Record<string, string> }>(`/instruments?${qs}`);
  },
  instrument: (id: string) => request<InstrumentDetail>(`/instruments/${encodeURIComponent(id)}`),
  history: (id: string, range: string, interval: "D" | "W" | "M" = "D", sma: number[] = []) =>
    request<History>(`/instruments/${encodeURIComponent(id)}/history?range=${range}&interval=${interval}${sma.length ? `&sma=${sma.join(",")}` : ""}`),
  compare: (ids: string[], range: string, opts: CompareOptions = {}) => {
    const extra = Object.entries(opts).filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => `&${k}=${encodeURIComponent(String(v))}`).join("");
    return request<Comparison>(`/compare?ids=${ids.map(encodeURIComponent).join(",")}&range=${range}${extra}`);
  },
  news: (p: { category?: string; instrument?: string } = {}) => {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]);
    return request<{ items: NewsItem[] }>(`/news?${qs}`);
  },
  newsItem: (id: string) => request<NewsItem>(`/news/${id}`),
  indicators: () => request<{ items: Indicator[] }>("/indicators"),
  indicator: (id: string) => request<Indicator>(`/indicators/${id}`),
  calendar: (p: { start?: string; end?: string; region?: string; min_importance?: number } = {}) => {
    const qs = new URLSearchParams(
      Object.entries(p).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
    return request<{ as_of: string; start: string; end: string; events: CalendarEvent[] }>(`/calendar?${qs}`);
  },
  realEstate: () => request<RealEstateOverview>("/real-estate/overview"),
  region: (id: string) => request<RegionDetail>(`/real-estate/regions/${id}`),
  housingFinance: () => request<HousingFinance>("/real-estate/housing-finance"),
  feed: (p: FeedParams) => request<FeedResponse>(`/intelligence/feed?${new URLSearchParams(p)}`),
  article: (id: string) => request<ArticleDetail>(`/intelligence/articles/${encodeURIComponent(id)}`),
  setArticleState: (id: string, patch: { saved?: boolean; read?: boolean; hidden?: boolean; note?: string }) =>
    request<Article["state"]>(`/intelligence/articles/${encodeURIComponent(id)}/state`, { method: "POST", body: json(patch) }),
  briefing: () => request<Briefing>("/intelligence/briefing"),
  newsPrefs: () => request<NewsPrefs>("/intelligence/preferences"),
  saveNewsPrefs: (p: Partial<NewsPrefs>) => request<NewsPrefs>("/intelligence/preferences", { method: "PUT", body: json(p) }),
  feedViews: () => request<{ items: FeedView[] }>("/intelligence/views"),
  createFeedView: (name: string, filters: FeedParams) => request<FeedView>("/intelligence/views", { method: "POST", body: json({ name, filters }) }),
  deleteFeedView: (id: number) => request<void>(`/intelligence/views/${id}`, { method: "DELETE" }),
  refreshNews: () => request<{ started: boolean; reason?: string; sources: NewsSource[] }>("/intelligence/refresh", { method: "POST" }),
  listings: (q: ListingQuery, refresh = false) =>
    request<ListingSearch>(`/real-estate/listings?${new URLSearchParams({ ...q, ...(refresh ? { refresh: "true" } : {}) })}`),
  recentListings: () => request<{ items: ListingSearch[] }>("/real-estate/listings/recent"),
  listing: (id: string, refresh = false) => request<{ offer: ListingDetail; freshness: ListingFreshness }>(
    `/real-estate/listings/${encodeURIComponent(id)}${refresh ? "?refresh=true" : ""}`),
  rentalAnalysis: (q: ListingQuery, refresh = false) =>
    request<RentalAnalysis>(`/real-estate/rental-analysis?${new URLSearchParams({ ...q, ...(refresh ? { refresh: "true" } : {}) })}`),
  listingProvider: () => request<ListingProviderStatus>("/real-estate/provider"),
  testListingProvider: () => request<ListingProviderStatus>("/real-estate/provider/test", { method: "POST" }),
  savedProperties: () => request<{ items: SavedProperty[] }>("/real-estate/saved"),
  saveProperty: (b: Omit<SavedProperty, "id" | "saved_at" | "note"> & { note?: string }) =>
    request<SavedProperty>("/real-estate/saved", { method: "POST", body: json(b) }),
  deleteSavedProperty: (id: number) => request<void>(`/real-estate/saved/${id}`, { method: "DELETE" }),
  search: (q: string) => request<{ items: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}`),

  watchlists: () => request<{ items: Watchlist[] }>("/watchlists"),
  createWatchlist: (name: string) => request<Watchlist>("/watchlists", { method: "POST", body: json({ name }) }),
  renameWatchlist: (id: number, name: string) =>
    request<Watchlist>(`/watchlists/${id}`, { method: "PATCH", body: json({ name }) }),
  deleteWatchlist: (id: number) => request<void>(`/watchlists/${id}`, { method: "DELETE" }),
  addToWatchlist: (id: number, instrument_id: string) =>
    request<Watchlist>(`/watchlists/${id}/items`, { method: "POST", body: json({ instrument_id }) }),
  removeFromWatchlist: (id: number, instrument_id: string) =>
    request<Watchlist>(`/watchlists/${id}/items/${instrument_id}`, { method: "DELETE" }),

  comparisons: () => request<{ items: SavedComparison[] }>("/workspace/comparisons"),
  saveComparison: (c: Omit<SavedComparison, "id">) =>
    request<SavedComparison>("/workspace/comparisons", { method: "POST", body: json(c) }),
  deleteComparison: (id: number) => request<void>(`/workspace/comparisons/${id}`, { method: "DELETE" }),
  notes: () => request<{ items: Note[] }>("/workspace/notes"),
  createNote: (n: { title: string; body: string; instrument_id?: string | null }) =>
    request<Note>("/workspace/notes", { method: "POST", body: json(n) }),
  updateNote: (id: number, n: { title: string; body: string; instrument_id?: string | null }) =>
    request<Note>(`/workspace/notes/${id}`, { method: "PUT", body: json(n) }),
  deleteNote: (id: number) => request<void>(`/workspace/notes/${id}`, { method: "DELETE" }),
  chartLayout: (instrumentId: string) => request<ChartLayout>(`/workspace/charts/${encodeURIComponent(instrumentId)}`),
  saveChartLayout: (instrumentId: string, body: { drawings: Drawing[]; settings: ChartLayout["settings"]; base_revision: number },
                    keepalive = false) =>
    request<ChartLayout>(`/workspace/charts/${encodeURIComponent(instrumentId)}`, { method: "PUT", body: json(body), keepalive }),
  resetDemo: () => request<{ status: string }>("/demo/reset", { method: "POST" }),

  authConfig: () => request<AuthConfig>("/auth/config"),
  authGoogleUrl: (returnTo = "/") =>
    request<{ url: string; state: string }>(`/auth/google/url?return_to=${encodeURIComponent(returnTo)}`),
  authGoogleCallback: (code: string, state?: string | null) =>
    request<{ user: UserProfile; preferences: UserPreferences; session_token: string; return_to: string }>(
      "/auth/google/callback", { method: "POST", body: json({ code, state }) }),
  authDevLogin: (data?: { email?: string; name?: string; picture?: string | null }) =>
    request<{ user: UserProfile; preferences: UserPreferences; session_token: string }>(
      "/auth/dev-login", { method: "POST", body: json(data ?? {}) }),
  authMe: () => request<AuthMeResponse>("/auth/me"),
  authLogout: () => request<{ status: string }>("/auth/logout", { method: "POST" }),
  account: () => request<AccountDetail>("/account"),
  updatePreferences: (p: Partial<UserPreferences>) =>
    request<UserPreferences>("/account/preferences", { method: "PATCH", body: json(p) }),
  exportAccountData: () => request<UserDataExport>("/account/export"),
  deleteAccount: () => request<void>("/account", { method: "DELETE" }),
};
