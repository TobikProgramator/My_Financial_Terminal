import clsx from "clsx";
import {
  BarChart3, Building2, CalendarDays, Compass, Database, GitCompareArrows, LayoutDashboard, Newspaper, PlayCircle,
  Search, Star, Table2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Delta, Kbd } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { TourOverlay } from "@/features/tour/TourOverlay";
import { Welcome } from "@/features/welcome/Welcome";
import { fmtDate, fmtLevel } from "@/lib/format";
import { useDashboard, useMeta } from "@/lib/hooks";
import { CommandPalette } from "./CommandPalette";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, tour: "nav-dashboard", end: true },
  { to: "/markets", label: "Markets", icon: Table2, tour: "nav-markets" },
  { to: "/compare", label: "Compare", icon: GitCompareArrows, tour: "nav-compare" },
  { to: "/watchlists", label: "Watchlists", icon: Star, tour: "nav-watchlists" },
  { to: "/intelligence", label: "Intelligence", icon: Newspaper, tour: "nav-intelligence" },
  { to: "/calendar", label: "Calendar & macro", icon: CalendarDays, tour: "nav-calendar" },
  { to: "/real-estate", label: "Real estate", icon: Building2, tour: "nav-realestate" },
  { to: "/workspace", label: "Workspace", icon: Compass, tour: "nav-workspace" },
];

export function Layout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const tour = useTour();
  const meta = useMeta();
  const location = useLocation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const demo = meta.data ? meta.data.mode === "demo" : true;

  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-accent-ink">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-[208px] shrink-0 flex-col border-r border-line bg-[#0c1016] md:flex">
        <Link to="/" className="flex h-12 items-center gap-2 border-b border-line px-4">
          <BarChart3 aria-hidden className="size-5 text-accent" strokeWidth={2.25} />
          <span className="leading-tight">
            <span className="block text-[13px] font-semibold tracking-tight">TS Financial</span>
            <span className="block text-[10px] tracking-[0.18em] text-muted uppercase">Intelligence</span>
          </span>
        </Link>
        <nav aria-label="Primary" className="flex-1 space-y-px overflow-y-auto p-2">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              data-tour={n.tour}
              className={({ isActive }) => clsx(
                "flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-[12.5px] transition-colors",
                isActive ? "bg-panel-3 text-ink shadow-[inset_2px_0_0_var(--color-accent)]" : "text-ink-2 hover:bg-panel-2 hover:text-ink",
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
            className="flex w-full items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-[12.5px] text-ink-2 hover:bg-panel-2 hover:text-ink"
          >
            <PlayCircle aria-hidden className="size-4" strokeWidth={1.75} />
            {tour.status === "completed" || tour.status === "skipped" ? "Replay guided tour" : "Start guided tour"}
          </button>
          <NavLink
            to="/data"
            className={({ isActive }) => clsx("flex items-center gap-2.5 rounded-[4px] px-2.5 py-1.5 text-[12.5px]",
              isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink")}
          >
            <Database aria-hidden className="size-4" strokeWidth={1.75} />
            Data &amp; sources
          </NavLink>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur">
          <div className="flex h-12 items-center gap-3 px-3 md:px-4">
            <Link to="/" className="flex items-center gap-2 md:hidden" aria-label="Home">
              <BarChart3 className="size-5 text-accent" />
            </Link>
            <button
              onClick={() => setPaletteOpen(true)}
              data-tour="search"
              className="flex h-8 w-full max-w-md min-w-0 items-center gap-2 rounded-[4px] border border-line bg-panel px-2.5 text-left text-[12.5px] text-muted hover:border-line-strong"
            >
              <Search aria-hidden className="size-3.5" />
              <span className="flex-1 truncate">Search<span className="hidden sm:inline"> instruments, indicators, regions…</span></span>
              <span className="hidden sm:inline"><Kbd>Ctrl K</Kbd></span>
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Link
                to="/data"
                data-tour="demo-indicator"
                data-tip-pos="bottom"
                data-tip={demo
                  ? "All prices, news, macro figures and property data in this build are simulated. No live data is connected."
                  : "Some series come from connected providers; others remain simulated. See Data & sources."}
                className={clsx("flex items-center gap-2 rounded-[4px] border px-2 py-1 text-[11px] font-medium",
                  demo ? "demo-hatch border-demo/40 text-demo" : "border-live/40 text-live")}
              >
                <span aria-hidden className={clsx("size-1.5 rounded-full", demo ? "bg-demo" : "bg-live")} />
                <span className="sm:hidden">{demo ? "DEMO" : "MIXED"}</span>
                <span className="hidden sm:inline">{demo ? "DEMO MODE" : "MIXED DATA"}</span>
                <span className="hidden font-normal text-ink-2 lg:inline">
                  {demo ? "Simulated data" : "Live + simulated"}{meta.data?.as_of ? ` · as of ${fmtDate(meta.data.as_of)}` : ""}
                </span>
              </Link>
            </div>
          </div>
          <TickerStrip />
          <nav aria-label="Primary (mobile)" className="flex gap-1 overflow-x-auto border-t border-line px-2 py-1 md:hidden">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}
                className={({ isActive }) => clsx("rounded px-2 py-1 text-[12px] whitespace-nowrap",
                  isActive ? "bg-panel-3 text-ink" : "text-ink-2")}>
                {n.label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main id="main" className="min-w-0 flex-1 p-3 md:p-4">
          <Outlet />
        </main>
        <footer className="border-t border-line px-4 py-2 text-[11px] text-muted">
          Demonstration build. Nothing on this platform is investment advice. Simulated values are labelled
          <span className="mx-1 text-demo">SIMULATED</span>throughout. Charts by{" "}
          <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="text-ink-2 underline-offset-2 hover:underline">
            TradingView Lightweight Charts™
          </a>.
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <TourOverlay />
      <Welcome />
    </div>
  );
}

const TICKER = ["SPX", "NDX", "SX5E", "PX", "BTC", "XAU", "BRENT", "EURUSD", "EURCZK", "US10Y"];

function TickerStrip() {
  const { data } = useDashboard();
  if (!data) return <div className="h-7 border-t border-line" />;
  const all = Object.values(data.snapshot).flat();
  const rows = TICKER.map((id) => all.find((r) => r.id === id)).filter((r) => r !== undefined);
  return (
    <div className="flex h-7 items-center gap-5 overflow-x-auto border-t border-line px-4 text-[11.5px] whitespace-nowrap" aria-label="Key markets">
      {rows.map((r) => (
        <Link key={r.id} to={`/asset/${r.id}`} className="flex items-center gap-1.5 hover:text-ink">
          <span className="font-medium text-ink-2">{r.symbol}</span>
          <span className="num text-ink">{fmtLevel(r.last, r.quote_type)}</span>
          <Delta value={r.perf["1D"]} quoteType={r.quote_type} />
        </Link>
      ))}
    </div>
  );
}
