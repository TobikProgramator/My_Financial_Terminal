import clsx from "clsx";
import { PlayCircle, Settings2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkline } from "@/components/charts/Sparkline";
import { TimeChart, type TimeSeriesInput } from "@/components/charts/TimeChart";
import { fmtEventValue, HEAT_SCALE, heatStyle, ImportanceDots } from "@/components/MarketBits";
import { Button, Delta, DemoTag, ErrorState, LoadingRows, Panel, RowSource, Segmented } from "@/components/ui";
import { COMPARE_DEMO } from "@/features/tour/steps";
import { useTour } from "@/features/tour/TourProvider";
import { ASSET_CLASS_LABEL, fmtChange, fmtDate, fmtDateTime, fmtLevel, fmtNum, fmtPeriod, SERIES_COLORS } from "@/lib/format";
import { useCompare, useDashboard, useWatchlists } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import type { Anomaly, Indicator, InstrumentSummary } from "@/lib/types";
import { useAuth } from "@/features/auth/AuthProvider";
import { useCurrency } from "@/features/currency/CurrencyContext";

const GROUPS: { key: string; label: string }[] = [
  { key: "indices", label: "Equity indices" },
  { key: "stocks", label: "Selected stocks" },
  { key: "crypto", label: "Crypto" },
  { key: "commodities", label: "Commodities" },
  { key: "fx", label: "Currencies" },
  { key: "rates", label: "Government bond yields" },
];
const PERIODS = ["1D", "1W", "1M", "3M", "YTD", "1Y", "3Y"] as const;
const PANELS = [
  { id: "chart", label: "Market performance chart" },
  { id: "snapshot", label: "Market snapshot" },
  { id: "cross", label: "Cross-asset performance" },
  { id: "anomalies", label: "Unusual movements" },
  { id: "macro", label: "Economy & calendar" },
  { id: "news", label: "Market intelligence" },
  { id: "watchlist", label: "Watchlist" },
] as const;
type PanelId = (typeof PANELS)[number]["id"];

export function DashboardPage() {
  const { data, error, isLoading, refetch } = useDashboard();
  const tour = useTour();
  const { preferences, updatePreferences } = useAuth();
  const [hidden, setHidden] = useState<PanelId[]>(() => {
    if (preferences?.dashboard_layout && preferences.dashboard_layout.length > 0) {
      return preferences.dashboard_layout as PanelId[];
    }
    return storage.get<PanelId[]>(KEYS.dashboardLayout, []);
  });

  useEffect(() => {
    if (preferences?.dashboard_layout) {
      setHidden(preferences.dashboard_layout as PanelId[]);
    }
  }, [preferences?.dashboard_layout]);

  const [customizing, setCustomizing] = useState(false);
  const customizeRef = useRef<HTMLDivElement>(null);
  const [startHereDone, setStartHereDone] = useState(() => storage.get<boolean>(KEYS.startHere, false));
  const dismissStartHere = () => {
    setStartHereDone(true);
    storage.set(KEYS.startHere, true);
  };
  useEffect(() => {
    if (!customizing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCustomizing(false);
    const onDown = (e: MouseEvent) => {
      if (!customizeRef.current?.contains(e.target as Node)) setCustomizing(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [customizing]);
  const show = (id: PanelId) => tour.active || !hidden.includes(id);
  const toggle = (id: PanelId) => {
    const next = hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
    setHidden(next);
    storage.set(KEYS.dashboardLayout, next);
    updatePreferences({ dashboard_layout: next });
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Market overview</h1>
          <p className="text-[12px] text-muted">
            {data ? <>Close of {fmtDate(data.as_of)} · {data.breadth.up} instruments up, {data.breadth.down} down</> : "Loading…"}
          </p>
        </div>
        <div className="relative" ref={customizeRef}>
          <Button onClick={() => setCustomizing((c) => !c)} aria-expanded={customizing}>
            <Settings2 className="size-3.5" />Customize
          </Button>
          {customizing && (
            <div className="absolute right-0 z-40 mt-1 w-56 border border-line-strong bg-panel-2 p-2 shadow-xl">
              <p className="px-1 pb-1 text-[11px] tracking-wider text-muted uppercase">Show panels</p>
              {PANELS.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-panel-3">
                  <input type="checkbox" className="accent-[var(--color-accent)]" checked={!hidden.includes(p.id)}
                    onChange={() => toggle(p.id)} />
                  {p.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {!startHereDone && !tour.active && (
        <section aria-label="Start here" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[8px] border border-line bg-panel px-4 py-3">
          <h2 className="text-[14px] font-semibold text-ink">New here? Three ways in</h2>
          <ul className="flex basis-full flex-col gap-y-2 text-[13px] sm:flex-1 sm:basis-0 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1">
            <li><Link to="/asset/NVDA" className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">Open a stock&apos;s research page</Link></li>
            <li><Link to={COMPARE_DEMO} className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">Compare stocks, bitcoin and gold</Link></li>
            <li>
              <button onClick={() => tour.start()} className="inline-flex items-center gap-1.5 text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                <PlayCircle aria-hidden className="size-3.5 text-accent" />Take the 4-minute tour
              </button>
            </li>
          </ul>
          <button onClick={dismissStartHere} aria-label="Dismiss start-here suggestions" className="-m-2 rounded p-2 text-muted hover:text-ink">
            <X aria-hidden className="size-4" />
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        {show("chart") && <MarketChart className="xl:col-span-8" />}
        {show("watchlist") && <WatchlistMini className="xl:col-span-4" />}
      </div>

      {show("snapshot") && (
        <Panel title="Market snapshot" tour="dash-snapshot">
          {isLoading || !data ? <LoadingRows rows={8} /> : (
            <div className="grid grid-cols-1 gap-px bg-line md:grid-cols-2 xl:grid-cols-3">
              {GROUPS.map((g) => <SnapshotGroup key={g.key} label={g.label} rows={data.snapshot[g.key] ?? []} />)}
            </div>
          )}
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        {show("cross") && (
          <Panel title="Cross-asset performance" tour="dash-cross-asset" className="xl:col-span-8"
            subtitle="Price return by period; yields in basis points">
            {isLoading || !data ? <LoadingRows /> : <CrossAssetTable rows={data.cross_asset} />}
          </Panel>
        )}
        {show("anomalies") && (
          <Panel title="Unusual movements" tour="dash-anomalies" className="xl:col-span-4">
            {isLoading || !data ? <LoadingRows /> : <AnomalyList items={data.anomalies} />}
          </Panel>
        )}
      </div>

      {show("macro") && (
        <div data-tour="dash-macro" className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-12">
          <Panel title="Economic indicators" className="xl:col-span-7"
            actions={<Link to="/calendar" className="text-[12px] text-ink-2 hover:text-ink">All indicators →</Link>}>
            {isLoading || !data ? <LoadingRows /> : (
              <IndicatorTable rows={data.indicators} />
            )}
          </Panel>
          <Panel title="Upcoming events" className="xl:col-span-5"
            actions={<Link to="/calendar" className="text-[12px] text-ink-2 hover:text-ink">Calendar →</Link>}>
            {isLoading || !data ? <LoadingRows /> : (
              <ul className="divide-y divide-line">
                {data.events.map((e) => (
                  <li key={e.id} className="flex items-center gap-2.5 px-3 py-1.5 text-[12px]">
                    <span className="num w-[84px] shrink-0 text-[12px] whitespace-nowrap text-muted">{fmtDate(e.scheduled_at, false)} {e.scheduled_at.slice(11, 16)}</span>
                    <span className="w-7 shrink-0 text-[11px] font-semibold text-ink-2">{e.region}</span>
                    <span className="min-w-0 flex-1 truncate text-ink">{e.title}</span>
                    {e.consensus !== null && (
                      <span className="num hidden text-[12px] text-muted sm:inline">
                        cons {fmtEventValue(e.consensus, e.unit)}
                      </span>
                    )}
                    <ImportanceDots n={e.importance} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {show("news") && (
        <Panel title="Market intelligence"
          actions={<><DemoTag /><Link to="/intelligence" className="text-[12px] text-ink-2 hover:text-ink">All items →</Link></>}>
          {isLoading || !data ? <LoadingRows /> : (
            <ul className="divide-y divide-line">
              {data.news.map((n) => (
                <li key={n.id}>
                  <Link to={`/intelligence?item=${n.id}`} className="block px-3 py-2 hover:bg-panel-2">
                    <p className="text-[13px] font-medium text-ink">{n.headline}</p>
                    <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-2">{n.summary}</p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      <span className="capitalize">{n.category.replace("_", " ")}</span> · <span className="num">{fmtDateTime(n.published_at)}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
    </div>
  );
}

const CHART_IDS = ["SPX", "NDX", "SX5E", "BTC", "XAU", "BRENT"];
const CHART_RANGES = ["3M", "6M", "YTD", "1Y", "3Y"] as const;

/** The dashboard's focal point: a handful of benchmarks across asset classes, rebased to 100. */
function MarketChart({ className }: { className?: string }) {
  const [range, setRange] = useState<(typeof CHART_RANGES)[number]>("1Y");
  const { data, error, isLoading, refetch } = useCompare(CHART_IDS, range);
  const fmt = useMemo(() => (v: number) => fmtNum(v, 1), []);
  const series: TimeSeriesInput[] = useMemo(() => !data ? [] : CHART_IDS.filter((id) => data.price_series[id]).map((id, i) => ({
    id, label: id, color: SERIES_COLORS[i], points: data.dates.map((t, k) => ({ t, v: data.price_series[id][k] })),
  })), [data]);
  return (
    <Panel title="Market performance" className={className}
      subtitle="Rebased to 100 at the start of the range"
      actions={
        <>
          <Segmented label="Chart range" options={CHART_RANGES} value={range} onChange={setRange} size="xs" />
          <Link to={`/compare?ids=${CHART_IDS.join(",")}&range=${range}`} className="text-[12px] text-ink-2 hover:text-ink">Compare →</Link>
        </>
      }>
      {error ? <ErrorState error={error} onRetry={() => refetch()} compact /> : isLoading || !data
        ? <div className="h-[340px] p-3"><LoadingRows rows={7} /></div>
        : <TimeChart series={series} height={310} format={fmt} baseline={100} ariaLabel={`Benchmarks rebased to 100 over ${range}`} />}
    </Panel>
  );
}

function SnapshotGroup({ label, rows }: { label: string; rows: InstrumentSummary[] }) {
  const navigate = useNavigate();
  const { format, isConverted } = useCurrency();
  return (
    <div className="bg-panel">
      <h3 className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{label}</h3>
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => navigate(`/asset/${r.id}`)}
              className="cursor-pointer border-t border-line/60 hover:bg-panel-2">
              <td className="w-full max-w-0 px-3 py-1">
                <Link to={`/asset/${r.id}`} className="flex min-w-0 items-baseline gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <RowSource sourceId={r.source_id} className="mr-1 self-center" /><span className="shrink-0 font-medium text-ink">{r.symbol}</span>
                  <span className="truncate text-[12px] text-muted">{r.name}</span>
                </Link>
              </td>
              <td
                className="num px-2 py-1 text-right text-ink"
                title={isConverted(r.currency) ? `${fmtLevel(r.last)} ${r.currency} native` : undefined}
              >
                {r.quote_type === "yield" ? fmtLevel(r.last, "yield") : format(r.last, r.currency, "price", { showSymbol: false })}
              </td>
              <td className="w-[70px] px-2 py-1 text-right"><Delta value={r.perf["1D"]} quoteType={r.quote_type} /></td>
              <td className="w-[64px] py-1 pr-3"><Sparkline values={r.spark} width={56} height={18} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IndicatorTable({ rows }: { rows: Indicator[] }) {
  const navigate = useNavigate();
  return (
    <table className="w-full text-[12px]">
      <thead>
        <tr className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
          <th scope="col" className="px-3 py-1.5 text-left font-medium">Indicator</th>
          <th scope="col" className="px-2 py-1.5 text-right font-medium">Latest</th>
          <th scope="col" className="px-2 py-1.5 text-right font-medium">Change</th>
          <th scope="col" className="hidden px-3 py-1.5 text-right font-medium sm:table-cell">Period</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((i) => {
          const l = i.latest;
          return (
            <tr key={i.id} onClick={() => navigate(`/calendar?indicator=${i.id}`)} className="cursor-pointer border-b border-line/60 hover:bg-panel-2">
              <td className="px-3 py-1">
                <Link to={`/calendar?indicator=${i.id}`} onClick={(e) => e.stopPropagation()} className="text-ink hover:underline">{i.name}</Link>
                <span className="ml-1.5 text-[11px] font-semibold text-muted">{i.region}</span>
              </td>
              <td className="num px-2 py-1 text-right text-ink">{l ? fmtEventValue(l.value, i.unit) : "—"}</td>
              <td className="num px-2 py-1 text-right text-ink-2">
                {i.change !== null && i.change !== 0 ? `${i.change > 0 ? "▲" : "▼"} ${fmtNum(Math.abs(i.change), i.unit === "k jobs" ? 0 : 2)}` : "—"}
              </td>
              <td className="hidden px-3 py-1 text-right text-muted sm:table-cell">
                {l ? (i.frequency === "D" ? fmtDate(l.period) : fmtPeriod(l.period, i.frequency)) : ""}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CrossAssetTable({ rows }: { rows: InstrumentSummary[] }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[12px]">
        <thead>
          <tr className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
            <th scope="col" className="px-3 py-1.5 text-left font-medium">Instrument</th>
            {PERIODS.map((p) => <th key={p} scope="col" className="px-1.5 py-1.5 text-right font-medium">{p}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="cursor-pointer border-b border-line/60 hover:bg-panel-2" onClick={() => navigate(`/asset/${r.id}`)}>
              <td className="px-3 py-1">
                <div className="flex items-center gap-2">
                  <RowSource sourceId={r.source_id} /><Link to={`/asset/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-ink hover:underline">{r.symbol}</Link>
                  <span className="text-[12px] text-muted">{ASSET_CLASS_LABEL[r.asset_class] ?? r.asset_class}</span>
                </div>
              </td>
              {PERIODS.map((p) => {
                const v = r.perf[p];
                const scale = HEAT_SCALE[p][r.quote_type];
                return (
                  <td key={p} className="num px-1.5 py-1 text-right" style={heatStyle(v, scale)}>
                    <span className={clsx(v === null || v === undefined ? "text-muted" : "text-ink")}>{fmtChange(v, r.quote_type, 1)}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-1.5 text-[12px] text-muted">
        Shading scales per horizon. “—” = history shorter than the period.
      </p>
    </div>
  );
}

function AnomalyList({ items }: { items: Anomaly[] }) {
  if (!items.length) return <p className="p-4 text-[12px] text-muted">No unusual movements in the last 5 sessions.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => (
        <li key={`${a.instrument_id}-${a.type}`} className="px-3 py-1.5 hover:bg-panel-2">
          <div className="flex items-start gap-2.5">
            <Link to={`/asset/${a.instrument_id}`} className="min-w-0 flex-1">
              <p className="truncate text-[13px] text-ink">
                <span className="font-medium">{a.instrument_id}</span> <span className="text-ink-2">{a.name}</span>
              </p>
              <p className="text-[12px] text-muted">{a.text} · {fmtDate(a.date, false)}</p>
            </Link>
            {a.change !== undefined && a.change !== null && <Delta value={a.change} quoteType={a.quote_type} className="text-[12px]" />}
          </div>
          {(a.news_count ?? 0) > 0 && (
            <Link to={`/intelligence?instrument=${a.instrument_id}`} className="text-[12px] text-ink-2 hover:text-ink hover:underline">
              Mentioned in {a.news_count} intelligence item{a.news_count === 1 ? "" : "s"} →
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

function WatchlistMini({ className }: { className?: string }) {
  const { data, isLoading, error } = useWatchlists();
  const [idx, setIdx] = useState(0);
  const lists = data?.items ?? [];
  const wl = lists[Math.min(idx, Math.max(0, lists.length - 1))];
  const { format, currency } = useCurrency();
  return (
    <Panel title="Watchlist" className={className}
      actions={
        <>
          {lists.length > 1 && (
            <select aria-label="Choose watchlist" value={wl?.id} onChange={(e) => setIdx(lists.findIndex((l) => l.id === Number(e.target.value)))}
              className="h-6 rounded-[4px] border border-line bg-bg px-1 text-[12px] text-ink">
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          <Link to="/watchlists" className="text-[12px] text-ink-2 hover:text-ink">Manage →</Link>
        </>
      }>
      {error ? <ErrorState error={error} compact /> : isLoading ? <LoadingRows /> : !wl ? (
        <p className="p-4 text-[12px] text-muted">No watchlists yet. <Link className="text-accent" to="/watchlists">Create one</Link>.</p>
      ) : (
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
              <th scope="col" className="px-3 py-1 text-left font-medium">Symbol</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">Last ({currency})</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">1D</th>
              <th scope="col" className="px-3 py-1 text-right font-medium">1M</th>
            </tr>
          </thead>
          <tbody>
            {wl.items.slice(0, 8).map((r) => (
              <tr key={r.id} className="border-b border-line/60 hover:bg-panel-2">
                <td className="px-3 py-1"><RowSource sourceId={r.source_id} className="mr-1.5" /><Link to={`/asset/${r.id}`} className="font-medium text-ink hover:underline">{r.symbol}</Link></td>
                <td className="num px-2 py-1 text-right">
                  {r.quote_type === "yield" ? fmtLevel(r.last, "yield") : format(r.last, r.currency, "price", { showSymbol: false })}
                </td>
                <td className="px-2 py-1 text-right"><Delta value={r.perf["1D"]} quoteType={r.quote_type} /></td>
                <td className="px-3 py-1 text-right"><Delta value={r.perf["1M"]} quoteType={r.quote_type} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
