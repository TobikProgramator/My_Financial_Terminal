/** localStorage wrapper that never throws (private mode, blocked storage, SSR). */
export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
  remove(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

export const KEYS = {
  onboarding: "tsfi.onboarding.v1",
  dashboardLayout: "tsfi.dashboard.v1",
  recent: "tsfi.recent.v1",
  chartStyle: "tsfi.chartStyle.v1",
  startHere: "tsfi.startHere.v1",
  currency: "tsfi.currency.v1",
  chartOptions: "tsfi.chartOptions.v1",
  explorerColumns: "tsfi.explorerColumns.v1",
  explorerViews: "tsfi.explorerViews.v1",
  overviewView: "tsfi.overviewView.v1",
  theme: "tsfi.theme.v1",
  sidebarWidth: "ts_sidebar_width", // pre-existing key names, kept so saved widths still load
  sidebarHidden: "ts_sidebar_hidden",
};
