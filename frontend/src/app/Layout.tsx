import clsx from "clsx";
import { Ellipsis, PanelLeft, PanelLeftClose, PlayCircle, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Delta, Kbd, Segmented } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { TourOverlay } from "@/features/tour/TourOverlay";
import { Welcome } from "@/features/welcome/Welcome";
import { fmtDate, fmtLevel } from "@/lib/format";
import { useDashboard, useFeatures, useMeta } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import { BrandMark } from "./BrandMark";
import { CommandPalette, MOD_KEY_LABEL } from "./CommandPalette";
import { UserMenu } from "./UserMenu";
import { DATA_NAV, MOBILE_MORE, MOBILE_TABS, NAV, visibleNav } from "./nav";
import { GoogleIcon } from "@/features/auth/GoogleIcon";
import { LoginModal } from "@/features/auth/LoginModal";
import { useAuth } from "@/features/auth/AuthProvider";
import { useCurrency, type DisplayCurrency } from "@/features/currency/CurrencyContext";
import type { UserProfile } from "@/lib/types";

const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

const SIDEBAR_DEFAULT = 208;
const SIDEBAR_MIN = 160;
const SIDEBAR_MAX = 380;
const SIDEBAR_COLLAPSE_AT = 120; // dragging narrower than this hides the sidebar
const clampSidebar = (w: number) => Math.min(Math.max(Math.round(w), SIDEBAR_MIN), SIDEBAR_MAX);

export function Layout() {
  const features = useFeatures();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const tour = useTour();
  const meta = useMeta();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);
  const { user, isAuthenticated, loginModalOpen, closeLoginModal, openLoginModal, returnTo } = useAuth();
  const { currency, setCurrency } = useCurrency();

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = storage.get<number>(KEYS.sidebarWidth, SIDEBAR_DEFAULT);
    return Number.isFinite(saved) ? clampSidebar(saved) : SIDEBAR_DEFAULT;
  });
  const [sidebarHidden, setSidebarHidden] = useState<boolean>(() => storage.get<boolean>(KEYS.sidebarHidden, false) === true);
  const [isDragging, setIsDragging] = useState(false);
  const draggingRef = useRef(false);

  const hideSidebar = (hidden: boolean) => {
    setSidebarHidden(hidden);
    storage.set(KEYS.sidebarHidden, hidden);
  };
  const toggleSidebar = () => setSidebarHidden((prev) => {
    storage.set(KEYS.sidebarHidden, !prev);
    return !prev;
  });
  const resizeTo = (w: number) => {
    const clamped = clampSidebar(w);
    setSidebarWidth(clamped);
    storage.set(KEYS.sidebarWidth, clamped);
  };

  const startResizing = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsDragging(true);
    draggingRef.current = true;

    const onPointerMove = (ev: PointerEvent) => {
      if (!draggingRef.current) return;
      if (ev.clientX < SIDEBAR_COLLAPSE_AT) {
        setSidebarHidden(true);
      } else {
        setSidebarHidden(false);
        setSidebarWidth(clampSidebar(ev.clientX));
      }
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      setIsDragging(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      if (ev.clientX < SIDEBAR_COLLAPSE_AT) hideSidebar(true);
      else { resizeTo(ev.clientX); hideSidebar(false); }
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };
  // the separator is focusable: arrows resize, Home/End jump to the limits
  const onResizeKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    const keys: Record<string, number> = { ArrowLeft: sidebarWidth - step, ArrowRight: sidebarWidth + step,
                                           Home: SIDEBAR_MIN, End: SIDEBAR_MAX };
    if (e.key in keys) { e.preventDefault(); resizeTo(keys[e.key]); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // New page: scroll to top, close the mobile sheet, and move focus to the content so screen readers
  // and keyboard users start at the new page rather than at the old link.
  useEffect(() => {
    window.scrollTo(0, 0);
    setMoreOpen(false);
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  const mode = meta.data?.mode ?? "demo";
  const demo = mode === "demo";
  const errors = meta.data?.provider_errors ?? [];
  const stale = !demo && !!meta.data?.as_of_stale;
  const tourDone = tour.status === "completed" || tour.status === "skipped";

  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-accent-ink">
        Skip to content
      </a>

      {isDragging && (
        <div className="fixed inset-0 z-50 cursor-col-resize select-none" />
      )}

      <aside
        style={{ width: sidebarHidden ? 0 : sidebarWidth }}
        className={clsx(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-sidebar md:flex relative",
          sidebarHidden && "!w-0 !border-r-0 overflow-hidden",
          !isDragging && "transition-[width] duration-150 ease-out",
        )}
      >
        <div
          style={{ width: sidebarWidth, minWidth: sidebarWidth }}
          className="flex h-full flex-col overflow-hidden"
        >
          <Link
            to="/"
            aria-label="TS Financial Intelligence, home"
            title="TS Financial Intelligence"
            className="flex h-12 items-center justify-center px-4 border-b border-line hover:opacity-85 transition-opacity overflow-hidden"
          >
            <BrandMark className="size-7 shrink-0 text-ink" />
          </Link>
          <nav aria-label="Primary" className="flex-1 space-y-0.5 overflow-y-auto p-2">
            {visibleNav(NAV, features).map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={"end" in n ? n.end : undefined}
                data-tour={n.tour}
                className={({ isActive }) => clsx(
                  "flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] transition-colors",
                  isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
                )}
              >
                <n.icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="space-y-1 border-t border-line p-2">
            <button
              onClick={() => tour.start()}
              data-tour="replay-tour"
              className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] text-ink-2 hover:bg-panel-2 hover:text-ink"
            >
              <PlayCircle aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              {tourDone ? "Replay guided tour" : "Start guided tour"}
            </button>
            <NavLink
              to={DATA_NAV.to}
              className={({ isActive }) => clsx("flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] transition-colors",
                isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink")}
            >
              <DATA_NAV.icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              {DATA_NAV.label}
            </NavLink>

            {/* User Account Bar in Sidebar */}
            {isAuthenticated && user ? (
              <NavLink
                to="/account"
                className={({ isActive }) => clsx(
                  "flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] transition-colors",
                  isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink"
                )}
              >
                {user.picture ? (
                  <img
                    src={user.picture}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="size-4 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <div className="flex size-4 items-center justify-center rounded-full bg-panel-2 text-[10px] font-semibold text-ink-2 shrink-0">
                    {user.name ? user.name[0].toUpperCase() : "U"}
                  </div>
                )}
                <span className="truncate flex-1 text-left font-medium text-[13px]">
                  {user.name || "Account"}
                </span>
              </NavLink>
            ) : (
              <button
                onClick={() => openLoginModal()}
                className="flex w-full items-center gap-2.5 rounded-[6px] border border-line bg-panel-2/60 px-2.5 py-1.5 text-[13px] text-ink font-medium hover:border-line-strong hover:bg-panel-2 transition-colors cursor-pointer"
              >
                <GoogleIcon className="size-4 shrink-0" />
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        </div>

        {/* Drag handle to resize sidebar */}
        {!sidebarHidden && (
          <div
            onPointerDown={startResizing}
            onKeyDown={onResizeKey}
            tabIndex={0}
            className="group absolute top-0 right-0 z-30 h-full w-2 -mr-1 cursor-col-resize select-none flex items-center justify-center hover:bg-line/40 focus-visible:bg-line/40 transition-colors"
            title="Drag to resize sidebar"
            aria-label="Resize sidebar"
            role="separator"
            aria-orientation="vertical"
            aria-valuenow={sidebarWidth}
            aria-valuemin={SIDEBAR_MIN}
            aria-valuemax={SIDEBAR_MAX}
          >
            <div className="h-8 w-0.5 rounded-full bg-line-strong/60 opacity-0 group-hover:opacity-100 group-active:opacity-100 transition-opacity" />
          </div>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center border-b border-line bg-bg/95 backdrop-blur">
          <div className="flex min-w-0 flex-1 items-center gap-2 px-3 md:gap-3 md:px-4">
            <button
              type="button"
              onClick={toggleSidebar}
              data-tip={sidebarHidden ? "Show sidebar (Ctrl+B)" : "Hide sidebar (Ctrl+B)"}
              data-tip-pos="bottom"
              aria-label={sidebarHidden ? "Show sidebar" : "Hide sidebar"}
              className="hidden md:flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-line bg-panel text-ink-2 hover:bg-panel-2 hover:text-ink transition-colors cursor-pointer"
            >
              {sidebarHidden ? <PanelLeft className="size-4" /> : <PanelLeftClose className="size-4" />}
            </button>
            <Link to="/" className="flex items-center md:hidden" aria-label="Home">
              <BrandMark className="size-6 text-ink" />
            </Link>
            <button
              onClick={() => setPaletteOpen(true)}
              data-tour="search"
              className="flex h-9 w-full max-w-md min-w-0 items-center gap-2 rounded-[6px] border border-line bg-panel px-2.5 text-left text-[13px] text-muted hover:border-line-strong md:h-8"
            >
              <Search aria-hidden className="size-3.5 shrink-0" />
              <span className="flex-1 truncate">Search<span className="hidden sm:inline"> instruments, indicators, regions…</span></span>
              <span className="hidden shrink-0 lg:inline"><Kbd>{MOD_KEY_LABEL}</Kbd> <Kbd>/</Kbd></span>
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Link
                to="/data"
                data-tour="demo-indicator"
                data-tip-pos="bottom"
                data-tip={(stale
                  ? `Most prices are from ${fmtDate(meta.data?.as_of)}, ${meta.data?.as_of_age_days} days ago: the data hasn't been refreshed since. Open Data & sources for details. `
                  : "") + (demo
                  ? "All prices, news, macro figures and property data are simulated. No real source is connected."
                  : mode === "mixed"
                    ? `Real end-of-day and official data from ${meta.data?.real_sources.length ?? 0} sources; everything else is simulated and labelled. Nothing here is real time.`
                    : "All series come from real end-of-day or official sources. Nothing here is real time.")}
                className={clsx("flex items-center gap-2 rounded-[6px] border px-2 py-1 text-[12px] font-medium",
                  demo ? "demo-hatch border-demo/40 text-demo" : "border-line-strong text-ink")}
              >
                <span aria-hidden className={clsx("size-1.5 rounded-full", demo ? "bg-demo" : "bg-ink-2")} />
                <span className="sm:hidden">{demo ? "DEMO" : mode === "mixed" ? "MIXED" : "REAL"}</span>
                <span className="hidden sm:inline">{demo ? "DEMO MODE" : mode === "mixed" ? "MIXED DATA" : "REAL DATA"}</span>
                <span className="hidden font-normal text-ink-2 lg:inline">
                  {demo ? "Simulated" : mode === "mixed" ? "End of day + simulated" : "End of day"}{meta.data?.as_of ? ` · as of ${fmtDate(meta.data.as_of)}` : ""}
                </span>
                {stale && (
                  <span className="rounded-[4px] border border-down/50 px-1 text-[11px] text-ink">Stale</span>
                )}
                {errors.length > 0 && (
                  <span className="rounded-[4px] border border-down/50 px-1 text-[11px] text-ink">
                    {errors.length} source{errors.length === 1 ? "" : "s"} failed
                  </span>
                )}
              </Link>

              {/* Display Currency Switcher */}
              <div className="hidden sm:flex items-center" data-tip="Active display currency" data-tip-pos="bottom">
                <Segmented
                  label="Display currency"
                  value={currency}
                  onChange={(v) => setCurrency(v as DisplayCurrency)}
                  options={["CZK", "EUR", "USD"] as const}
                  size="xs"
                />
              </div>

              {/* User Avatar Popover Menu in Top Header */}
              <UserMenu />
            </div>
          </div>
        </header>
        <div className="z-20 bg-bg/95 md:sticky md:top-12 md:backdrop-blur">
          <TickerStrip />
        </div>
        <main ref={mainRef} id="main" tabIndex={-1} className="min-w-0 flex-1 p-3 pb-24 outline-none md:p-4 md:pb-4">
          <Outlet />
        </main>
        <footer className="border-t border-line px-4 py-2 pb-24 text-[12px] text-muted md:pb-2">
          {demo ? "Demonstration build" : mode === "mixed" ? "Real end-of-day data where labelled; other series simulated" : "End-of-day and official data, nothing real time"}, not investment advice. Dates and times in UTC. Charts by{" "}
          <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="text-ink-2 underline-offset-2 hover:underline">
            TradingView Lightweight Charts™
          </a>.
        </footer>
      </div>

      <MobileTabs
        open={moreOpen}
        setOpen={setMoreOpen}
        onTour={() => { setMoreOpen(false); tour.start(); }}
        tourDone={tourDone}
        user={user}
        onLogin={() => { setMoreOpen(false); openLoginModal(); }}
      />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <TourOverlay />
      <Welcome />
      <LoginModal open={loginModalOpen} onClose={closeLoginModal} returnTo={returnTo} />
    </div>
  );
}

/** Mobile navigation: four primary destinations plus a "More" sheet. 56px bar, 44px+ targets. */
function MobileTabs({
  open,
  setOpen,
  onTour,
  tourDone,
  user,
  onLogin,
}: {
  open: boolean;
  setOpen: (v: boolean) => void;
  onTour: () => void;
  tourDone: boolean;
  user?: UserProfile | null;
  onLogin?: () => void;
}) {
  const features = useFeatures();
  const tab = "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] transition-colors";
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onMouseDown={() => setOpen(false)}>
          <div
            id="more-sheet"
            role="dialog"
            aria-label="More sections"
            onMouseDown={(e) => e.stopPropagation()}
            className="glass absolute inset-x-0 bottom-14 rounded-t-[8px] p-2 pb-3"
          >
            {/* User status in mobile sheet */}
            <div className="mb-2 border-b border-line pb-2">
              {user ? (
                <NavLink
                  to="/account"
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 rounded-[6px] bg-panel px-3 py-2 text-ink hover:bg-panel-3"
                >
                  {user.picture ? (
                    <img
                      src={user.picture}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="size-7 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <span className="flex size-7 items-center justify-center rounded-full bg-panel-3 text-[12px] font-semibold text-accent shrink-0">
                      {user.name ? user.name[0].toUpperCase() : "U"}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink">{user.name}</p>
                    <p className="truncate text-[11px] text-muted">{user.email}</p>
                  </div>
                  <span className="text-[11px] text-ink-2">Manage &rarr;</span>
                </NavLink>
              ) : (
                <button
                  onClick={() => {
                    setOpen(false);
                    onLogin?.();
                  }}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] border border-line bg-panel px-3 text-[13px] font-medium text-ink hover:border-line-strong cursor-pointer"
                >
                  <GoogleIcon className="size-4 shrink-0" />
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>

            <ul className="grid grid-cols-1">
              {visibleNav(MOBILE_MORE, features).map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    onClick={() => setOpen(false)}
                    className={({ isActive }) =>
                      clsx(
                        "flex min-h-11 items-center gap-3 rounded-[6px] px-3 text-[14px]",
                        isActive ? "bg-panel-3 text-ink" : "text-ink-2"
                      )
                    }
                  >
                    <n.icon aria-hidden className="size-4" strokeWidth={1.75} />
                    {n.label}
                  </NavLink>
                </li>
              ))}
              <li>
                <button
                  onClick={onTour}
                  className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-3 text-left text-[14px] text-ink-2"
                >
                  <PlayCircle aria-hidden className="size-4" strokeWidth={1.75} />
                  {tourDone ? "Replay guided tour" : "Start guided tour"}
                </button>
              </li>
            </ul>
          </div>
        </div>
      )}
      <nav aria-label="Primary (mobile)" className="fixed inset-x-0 bottom-0 z-50 flex border-t border-line-strong bg-sidebar md:hidden">
        {MOBILE_TABS.map((n) => (
          <NavLink key={n.to} to={n.to} end={"end" in n ? n.end : undefined}
            className={({ isActive }) => clsx(tab, isActive ? "text-ink" : "text-ink-2")}>
            <n.icon aria-hidden className="size-5" strokeWidth={1.75} />
            {n.label}
          </NavLink>
        ))}
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="more-sheet"
          className={clsx(tab, open ? "text-ink" : "text-ink-2")}>
          {open ? <X aria-hidden className="size-5" /> : <Ellipsis aria-hidden className="size-5" />}
          More
        </button>
      </nav>
    </>
  );
}

const TICKER = ["SPX", "NDX", "SX5E", "PX", "BTC", "XAU", "BRENT", "EURUSD", "EURCZK", "US10Y"];

function TickerStrip() {
  const { data, isError } = useDashboard();
  if (isError) {
    return <div className="flex h-8 items-center border-b border-line px-4 text-[12px] text-muted">Key markets are unavailable right now.</div>;
  }
  if (!data) {
    return (
      <div className="flex h-8 items-center gap-5 border-b border-line px-4" role="status" aria-label="Loading key markets">
        {Array.from({ length: 5 }, (_, i) => <span key={i} aria-hidden className="h-3 w-24 animate-pulse rounded-[4px] bg-panel-2" />)}
      </div>
    );
  }
  const all = Object.values(data.snapshot).flat();
  const rows = TICKER.map((id) => all.find((r) => r.id === id)).filter((r) => r !== undefined);
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label="Key markets"
      className="flex h-8 items-center gap-5 overflow-x-auto border-b border-line px-4 text-[12px] whitespace-nowrap"
    >
      {rows.map((r) => (
        <Link key={r.id} to={`/asset/${r.id}`} data-tip={r.name} data-tip-pos="bottom" className="flex items-center gap-1.5 hover:text-ink">
          <span className="font-medium text-ink-2">{r.symbol}</span>
          <span className="sr-only">{r.name}</span>
          <span className="num text-ink">{fmtLevel(r.last, r.quote_type)}</span>
          <Delta value={r.perf["1D"]} quoteType={r.quote_type} />
        </Link>
      ))}
    </div>
  );
}
