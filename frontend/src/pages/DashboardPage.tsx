import clsx from "clsx";
import { Activity, Settings2, Sparkles } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkline } from "@/components/charts/Sparkline";
import { fmtEventValue, HEAT_SCALE, heatStyle, ImportanceDots, IndicatorTile, KindIcon } from "@/components/MarketBits";
import { Button, ClassTag, Delta, DemoTag, ErrorState, LoadingRows, Panel } from "@/components/ui";
import { useTour } from "@/features/tour/TourProvider";
import { fmtChange, fmtDate, fmtDateTime, fmtLevel } from "@/lib/format";
import { useDashboard, useWatchlists } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import type { Anomaly, InstrumentSummary } from "@/lib/types";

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
  const [hidden, setHidden] = useState<PanelId[]>(() => storage.get<PanelId[]>(KEYS.dashboardLayout, []));
  const [customizing, setCustomizing] = useState(false);
  const show = (id: PanelId) => tour.active || !hidden.includes(id);
  const toggle = (id: PanelId) => {
    const next = hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
    setHidden(next);
    storage.set(KEYS.dashboardLayout, next);
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight">Market overview</h1>
          <p className="text-[12px] text-muted">
            {data ? <>Close of {fmtDate(data.as_of)} · {data.breadth.up} instruments up, {data.breadth.down} down</> : "Loading…"}
            {" "}<DemoTag className="ml-1 align-middle" />
          </p>
        </div>
        <div className="relative">
          <Button onClick={() => setCustomizing((c) => !c)} aria-expanded={customizing}>
            <Settings2 className="size-3.5" />Customize
          </Button>
          {customizing && (
            <div className="absolute right-0 z-40 mt-1 w-56 border border-line-strong bg-panel-2 p-2 shadow-xl">
              <p className="px-1 pb-1 text-[10.5px] tracking-wider text-muted uppercase">Show panels</p>
              {PANELS.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[12.5px] hover:bg-panel-3">
                  <input type="checkbox" className="accent-[var(--color-accent)]" checked={!hidden.includes(p.id)}
                    onChange={() => toggle(p.id)} />
                  {p.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {show("snapshot") && (
        <Panel title="Market snapshot" tour="dash-snapshot" subtitle="Latest close · 1-day change · 3-month trend">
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
            subtitle="Total price return (yields: change in basis points), native currency">
            {isLoading || !data ? <LoadingRows /> : <CrossAssetTable rows={data.cross_asset} />}
          </Panel>
        )}
        {show("anomalies") && (
          <Panel title="Unusual movements" tour="dash-anomalies" className="xl:col-span-4"
            subtitle="Detected from the data over the last 5 sessions">
            {isLoading || !data ? <LoadingRows /> : <AnomalyList items={data.anomalies} />}
          </Panel>
        )}
      </div>

      {show("macro") && (
        <div data-tour="dash-macro" className="grid grid-cols-1 items-start gap-3 xl:grid-cols-12">
          <Panel title="Economic indicators" className="xl:col-span-7" subtitle="Policy rates, inflation, growth, labour"
            actions={<Link to="/calendar" className="text-[11.5px] text-ink-2 hover:text-ink">All indicators →</Link>}>
            {isLoading || !data ? <LoadingRows /> : (
              <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
                {data.indicators.map((i) => <IndicatorTile key={i.id} ind={i} />)}
              </div>
            )}
          </Panel>
          <Panel title="Upcoming events" className="xl:col-span-5"
            actions={<Link to="/calendar" className="text-[11.5px] text-ink-2 hover:text-ink">Calendar →</Link>}>
            {isLoading || !data ? <LoadingRows /> : (
              <ul className="divide-y divide-line">
                {data.events.map((e) => (
                  <li key={e.id} className="flex items-center gap-2.5 px-3 py-1.5 text-[12px]">
                    <span className="num w-[84px] shrink-0 text-[11px] whitespace-nowrap text-muted">{fmtDate(e.scheduled_at, false)} {e.scheduled_at.slice(11, 16)}</span>
                    <KindIcon kind={e.kind} />
                    <span className="w-7 shrink-0 text-[10.5px] font-semibold text-ink-2">{e.region}</span>
                    <span className="min-w-0 flex-1 truncate text-ink">{e.title}</span>
                    {e.consensus !== null && (
                      <span className="num hidden text-[11px] text-muted sm:inline">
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

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-12">
        {show("news") && (
          <Panel title="Market intelligence" className="xl:col-span-7"
            actions={<Link to="/intelligence" className="text-[11.5px] text-ink-2 hover:text-ink">All items →</Link>}>
            {isLoading || !data ? <LoadingRows /> : (
              <ul className="divide-y divide-line">
                {data.news.map((n) => (
                  <li key={n.id}>
                    <Link to={`/intelligence?item=${n.id}`} className="block px-3 py-2 hover:bg-panel-2">
                      <div className="flex items-center gap-2 text-[10.5px] text-muted">
                        <span className="tracking-wider uppercase">{n.category.replace("_", " ")}</span>
                        <span>·</span><span className="num">{fmtDateTime(n.published_at)}</span>
                        <DemoTag className="ml-auto" />
                      </div>
                      <p className="mt-0.5 text-[13px] font-medium text-ink">{n.headline}</p>
                      <p className="mt-0.5 line-clamp-1 text-[12px] text-ink-2">{n.summary}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
        {show("watchlist") && <WatchlistMini className="xl:col-span-5" />}
      </div>
    </div>
  );
}

function SnapshotGroup({ label, rows }: { label: string; rows: InstrumentSummary[] }) {
  const navigate = useNavigate();
  return (
    <div className="bg-panel">
      <h3 className="px-3 pt-2 pb-1 text-[10.5px] font-semibold tracking-wider text-muted uppercase">{label}</h3>
      <table className="w-full text-[12px]">
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} onClick={() => navigate(`/asset/${r.id}`)}
              className="cursor-pointer border-t border-line/60 hover:bg-panel-2">
              <td className="max-w-0 px-3 py-1">
                <Link to={`/asset/${r.id}`} className="flex min-w-0 items-baseline gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <span className="shrink-0 font-medium text-ink">{r.symbol}</span>
                  <span className="truncate text-[11px] text-muted">{r.name}</span>
                </Link>
              </td>
              <td className="num px-2 py-1 text-right text-ink">{fmtLevel(r.last, r.quote_type)}</td>
              <td className="w-[74px] px-2 py-1 text-right"><Delta value={r.perf["1D"]} quoteType={r.quote_type} /></td>
              <td className="w-[90px] py-1 pr-3"><Sparkline values={r.spark} width={84} height={20} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CrossAssetTable({ rows }: { rows: InstrumentSummary[] }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[12px]">
        <thead>
          <tr className="border-b border-line text-[10.5px] tracking-wider text-muted uppercase">
            <th scope="col" className="px-3 py-1.5 text-left font-medium">Instrument</th>
            {PERIODS.map((p) => <th key={p} scope="col" className="px-1.5 py-1.5 text-right font-medium">{p}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="cursor-pointer border-b border-line/60 hover:bg-panel-2" onClick={() => navigate(`/asset/${r.id}`)}>
              <td className="px-3 py-1">
                <div className="flex items-center gap-2">
                  <Link to={`/asset/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-ink hover:underline">{r.symbol}</Link>
                  <ClassTag cls={r.asset_class} />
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
      <p className="px-3 py-1.5 text-[10.5px] text-muted">
        Cell shading scales per horizon (e.g. ±2% for 1D, ±30% for 1Y) so short and long periods are equally readable. “—” = history shorter than the period.
      </p>
    </div>
  );
}

function AnomalyList({ items }: { items: Anomaly[] }) {
  if (!items.length) return <p className="p-4 text-[12px] text-muted">No unusual movements in the last 5 sessions.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((a) => (
        <li key={`${a.instrument_id}-${a.type}`}>
          <Link to={`/asset/${a.instrument_id}`} className="flex items-start gap-2.5 px-3 py-2 hover:bg-panel-2">
            {a.type === "unusual_move" ? <Activity aria-hidden className="mt-0.5 size-3.5 text-accent" />
              : <Sparkles aria-hidden className="mt-0.5 size-3.5 text-info" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] text-ink">
                <span className="font-medium">{a.instrument_id}</span> <span className="text-ink-2">{a.name}</span>
              </p>
              <p className="text-[11.5px] text-muted">{a.text} · {fmtDate(a.date, false)}</p>
            </div>
            {a.change !== undefined && a.change !== null && <Delta value={a.change} quoteType={a.quote_type} className="text-[12px]" />}
          </Link>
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
  return (
    <Panel title="Watchlist" className={className}
      actions={
        <>
          {lists.length > 1 && (
            <select aria-label="Choose watchlist" value={wl?.id} onChange={(e) => setIdx(lists.findIndex((l) => l.id === Number(e.target.value)))}
              className="h-6 rounded-[3px] border border-line bg-bg px-1 text-[11.5px] text-ink">
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          <Link to="/watchlists" className="text-[11.5px] text-ink-2 hover:text-ink">Manage →</Link>
        </>
      }>
      {error ? <ErrorState error={error} compact /> : isLoading ? <LoadingRows /> : !wl ? (
        <p className="p-4 text-[12px] text-muted">No watchlists yet. <Link className="text-accent" to="/watchlists">Create one</Link>.</p>
      ) : (
        <table className="w-full text-[12px]">
          <tbody>
            {wl.items.slice(0, 8).map((r) => (
              <tr key={r.id} className="border-b border-line/60 hover:bg-panel-2">
                <td className="px-3 py-1"><Link to={`/asset/${r.id}`} className="font-medium text-ink hover:underline">{r.symbol}</Link></td>
                <td className="num px-2 py-1 text-right">{fmtLevel(r.last, r.quote_type)}</td>
                <td className="px-2 py-1 text-right"><Delta value={r.perf["1D"]} quoteType={r.quote_type} /></td>
                <td className="px-3 py-1 text-right"><Delta value={r.perf["1M"]} quoteType={r.quote_type} /><span className="ml-1 text-[10px] text-muted">1M</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
