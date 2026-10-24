import clsx from "clsx";
import { Ellipsis, PlayCircle, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Delta, Kbd } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { TourOverlay } from "@/features/tour/TourOverlay";
import { Welcome } from "@/features/welcome/Welcome";
import { fmtDate, fmtLevel } from "@/lib/format";
import { useDashboard, useMeta } from "@/lib/hooks";
import { BrandMark } from "./BrandMark";
import { CommandPalette, MOD_KEY_LABEL } from "./CommandPalette";
import { DATA_NAV, MOBILE_MORE, MOBILE_TABS, NAV } from "./nav";

const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

export function Layout() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const tour = useTour();
  const meta = useMeta();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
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
  const tourDone = tour.status === "completed" || tour.status === "skipped";

  return (
    <div className="flex min-h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-accent focus:p-2 focus:text-accent-ink">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-[208px] shrink-0 flex-col border-r border-line bg-sidebar md:flex">
        <Link to="/" className="flex h-12 items-center gap-2.5 border-b border-line px-4">
          <BrandMark className="size-6 text-ink" />
          <span className="leading-tight">
            <span className="block text-[14px] font-semibold tracking-tight">TS Financial</span>
            <span className="block text-[11px] tracking-[0.18em] text-muted uppercase">Intelligence</span>
          </span>
        </Link>
        <nav aria-label="Primary" className="flex-1 space-y-px overflow-y-auto p-2">
          {NAV.map((n) => (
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
              {({ isActive }) => (
                <>
                  <n.icon aria-hidden className={clsx("size-4 shrink-0", isActive && "text-accent")} strokeWidth={1.75} />
                  {n.label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-1 border-t border-line p-2">
          <button
            onClick={() => tour.start()}
            data-tour="replay-tour"
            className="flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] text-ink-2 hover:bg-panel-2 hover:text-ink"
          >
            <PlayCircle aria-hidden className="size-4 text-accent" strokeWidth={1.75} />
            {tourDone ? "Replay guided tour" : "Start guided tour"}
          </button>
          <NavLink
            to={DATA_NAV.to}
            className={({ isActive }) => clsx("flex items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-[13px] transition-colors",
              isActive ? "bg-panel-3 text-ink" : "text-ink-2 hover:bg-panel-2 hover:text-ink")}
          >
            {({ isActive }) => (
              <>
                <DATA_NAV.icon aria-hidden className={clsx("size-4", isActive && "text-accent")} strokeWidth={1.75} />
                {DATA_NAV.label}
              </>
            )}
          </NavLink>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur">
          <div className="flex h-12 items-center gap-2 px-3 md:gap-3 md:px-4">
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
              <span className="hidden sm:inline"><Kbd>{MOD_KEY_LABEL}</Kbd> <Kbd>/</Kbd></span>
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Link
                to="/data"
                data-tour="demo-indicator"
                data-tip-pos="bottom"
                data-tip={demo
                  ? "All prices, news, macro figures and property data are simulated. No real source is connected."
                  : mode === "mixed"
                    ? `Real end-of-day and official data from ${meta.data?.real_sources.length ?? 0} sources; everything else is simulated and labelled. Nothing here is real time.`
                    : "All series come from real end-of-day or official sources. Nothing here is real time."}
                className={clsx("flex items-center gap-2 rounded-[6px] border px-2 py-1 text-[12px] font-medium",
                  demo ? "demo-hatch border-demo/40 text-demo" : "border-line-strong text-ink")}
              >
                <span aria-hidden className={clsx("size-1.5 rounded-full", demo ? "bg-demo" : "bg-ink-2")} />
                <span className="sm:hidden">{demo ? "DEMO" : mode === "mixed" ? "MIXED" : "REAL"}</span>
                <span className="hidden sm:inline">{demo ? "DEMO MODE" : mode === "mixed" ? "MIXED DATA" : "REAL DATA"}</span>
                <span className="hidden font-normal text-ink-2 lg:inline">
                  {demo ? "Simulated" : mode === "mixed" ? "End of day + simulated" : "End of day"}{meta.data?.as_of ? ` · as of ${fmtDate(meta.data.as_of)}` : ""}
                </span>
                {errors.length > 0 && (
                  <span className="rounded-[4px] border border-down/50 px-1 text-[11px] text-ink">
                    {errors.length} source{errors.length === 1 ? "" : "s"} failed
                  </span>
                )}
              </Link>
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
          {demo ? "Demonstration build" : "Real end-of-day data where labelled; other series simulated"}, not investment advice. Dates and times in UTC. Charts by{" "}
          <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="text-ink-2 underline-offset-2 hover:underline">
            TradingView Lightweight Charts™
          </a>.
        </footer>
      </div>

      <MobileTabs open={moreOpen} setOpen={setMoreOpen} onTour={() => { setMoreOpen(false); tour.start(); }} tourDone={tourDone} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <TourOverlay />
      <Welcome />
    </div>
  );
}

/** Mobile navigation: four primary destinations plus a "More" sheet. 56px bar, 44px+ targets. */
function MobileTabs({ open, setOpen, onTour, tourDone }: {
  open: boolean; setOpen: (v: boolean) => void; onTour: () => void; tourDone: boolean;
}) {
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
            className="absolute inset-x-0 bottom-14 border-t border-line-strong bg-panel-2 p-2 pb-3"
          >
            <ul className="grid grid-cols-1">
              {MOBILE_MORE.map((n) => (
                <li key={n.to}>
                  <NavLink to={n.to}
                    className={({ isActive }) => clsx("flex min-h-11 items-center gap-3 rounded-[6px] px-3 text-[14px]",
                      isActive ? "bg-panel-3 text-ink" : "text-ink-2")}>
                    <n.icon aria-hidden className="size-4" strokeWidth={1.75} />{n.label}
                  </NavLink>
                </li>
              ))}
              <li>
                <button onClick={onTour} className="flex min-h-11 w-full items-center gap-3 rounded-[6px] px-3 text-left text-[14px] text-ink-2">
                  <PlayCircle aria-hidden className="size-4 text-accent" strokeWidth={1.75} />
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
            {({ isActive }) => (
              <>
                <n.icon aria-hidden className={clsx("size-5", isActive && "text-accent")} strokeWidth={1.75} />
                {n.label}
              </>
            )}
          </NavLink>
        ))}
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="more-sheet"
          className={clsx(tab, open ? "text-ink" : "text-ink-2")}>
          {open ? <X aria-hidden className="size-5 text-accent" /> : <Ellipsis aria-hidden className="size-5" />}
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
    return <div className="flex h-8 items-center border-t border-line px-4 text-[12px] text-muted">Key markets are unavailable right now.</div>;
  }
  if (!data) {
    return (
      <div className="flex h-8 items-center gap-5 border-t border-line px-4" role="status" aria-label="Loading key markets">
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
      className="flex h-8 items-center gap-5 overflow-x-auto border-t border-line px-4 text-[12px] whitespace-nowrap"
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
