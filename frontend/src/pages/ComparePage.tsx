import clsx from "clsx";
import { AlertTriangle, Save, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { TimeChart, type TimeSeriesInput } from "@/components/charts/TimeChart";
import { InstrumentPicker } from "@/components/InstrumentPicker";
import { Button, ClassTag, Delta, EmptyState, ErrorState, Panel, RowSource, Segmented, Select, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { fmtDate, fmtLevel, fmtNum, fmtPct, SERIES_COLORS } from "@/lib/format";
import { useCompare, useInstruments, useInvalidatingMutation } from "@/lib/hooks";
import type { CompareMetric, Comparison } from "@/lib/types";

const RANGES = ["1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX"] as const;
type View = "rebased" | "price" | "relative" | "rolling";
const VIEWS: { value: View; label: string }[] = [
  { value: "rebased", label: "Rebased" }, { value: "price", label: "Price" },
  { value: "relative", label: "Relative" }, { value: "rolling", label: "Rolling corr." },
];
const WINDOWS = [21, 63, 126, 252];
const PRESETS = [
  { label: "Stocks vs oil vs bitcoin", ids: ["SPX", "BRENT", "BTC"] },
  { label: "Global equity indices", ids: ["SPX", "SX5E", "DAX", "N225"] },
  { label: "Czech assets", ids: ["CEZ", "KOMB", "ERBAG", "MONET", "EURCZK"] },
  { label: "AI leaders", ids: ["NVDA", "MSFT", "GOOGL", "NDX"] },
  { label: "Energy & rates", ids: ["BRENT", "WTI", "NG", "TLT"] },
];
const MAX = 8;

/** Keeps each instrument's colour stable while others are added or removed. */
function useSlots(ids: string[]) {
  const slots = useRef(new Map<string, number>());
  const m = slots.current;
  for (const k of [...m.keys()]) if (!ids.includes(k)) m.delete(k);
  for (const id of ids) {
    if (!m.has(id)) {
      const used = new Set(m.values());
      let s = 0;
      while (used.has(s)) s++;
      m.set(id, s);
    }
  }
  return (id: string) => SERIES_COLORS[(m.get(id) ?? 0) % SERIES_COLORS.length];
}

export function ComparePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // presets use only instruments that exist (have a data source); a preset left with < 2 is hidden
  const directory = useInstruments({});
  const presets = useMemo(() => {
    const known = new Set((directory.data?.items ?? []).filter((i) => i.last !== null).map((i) => i.id));
    if (!directory.data) return [];
    return PRESETS.map((p) => ({ ...p, ids: p.ids.filter((i) => known.has(i)) })).filter((p) => p.ids.length >= 2);
  }, [directory.data]);
  const ids = useMemo(() => (params.get("ids") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, MAX), [params]);
  const range = params.get("range") ?? "1Y";
  const view = (VIEWS.some((v) => v.value === params.get("view")) ? params.get("view") : "rebased") as View;
  const ccy = params.get("ccy") ?? "";
  const windowDays = Number(params.get("window")) || 63;
  const needsBench = view === "relative" || view === "rolling";
  const bench = params.get("bench") ?? (needsBench ? ids.find((i) => i !== ids[0]) ?? ids[0] ?? "" : "");
  const colorOf = useSlots(ids);
  const { data, error, isLoading, isFetching, refetch } = useCompare(ids, range, {
    currency: ccy || undefined, benchmark: needsBench ? bench : undefined, window: view === "rolling" ? windowDays : undefined,
  });
  const [emph, setEmph] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const save = useInvalidatingMutation((name: string) => api.saveComparison({ name, instrument_ids: ids, range }), [["comparisons"]]);

  // Build the URL by hand so ids stay readable and shareable (?ids=SPX,BTC rather than SPX%2CBTC).
  const go = (next: string[], r: string, extra: Record<string, string | null> = {}) => {
    const keep = new URLSearchParams(params);
    keep.delete("ids");
    keep.delete("range");
    for (const [k, v] of Object.entries(extra)) if (v === null || v === "") keep.delete(k); else keep.set(k, v);
    const rest = keep.toString();
    navigate(`/compare?ids=${next.join(",")}&range=${r}${rest ? `&${rest}` : ""}`, { replace: true });
  };
  const setParam = (k: string, v: string | null) => go(ids, range, { [k]: v });

  // Opening /compare with no ids at all starts from the first preset so the page is useful immediately.
  // An explicit empty selection (`ids=`) is respected, so removing every instrument still shows the empty state.
  const hasIdsParam = params.has("ids");
  useEffect(() => {
    if (!hasIdsParam && presets.length) navigate(`/compare?ids=${presets[0].ids.join(",")}&range=${range}`, { replace: true });
  }, [hasIdsParam, navigate, range, presets]);
  const setIds = (next: string[]) => go(next, range);
  const setRange = (r: string) => go(ids, r);

  const priceSeries: TimeSeriesInput[] = useMemo(() => !data ? [] : Object.entries(data.price_series).map(([id, vals]) => ({
    id, label: id, color: colorOf(id), points: data.dates.map((t, i) => ({ t, v: vals[i] })),
  })), [data, colorOf]);
  const yieldSeries: TimeSeriesInput[] = useMemo(() => !data ? [] : Object.entries(data.yield_series).map(([id, vals]) => ({
    id, label: id, color: colorOf(id), points: data.dates.map((t, i) => ({ t, v: vals[i] })),
  })), [data, colorOf]);
  const relSeries: TimeSeriesInput[] = useMemo(() => !data?.relative_series ? [] : Object.entries(data.relative_series).map(([id, vals]) => ({
    id, label: `${id} / ${data.benchmark}`, color: colorOf(id), points: data.dates.map((t, i) => ({ t, v: vals[i] })),
  })), [data, colorOf]);
  const rollSeries: TimeSeriesInput[] = useMemo(() => !data?.rolling_correlation ? [] : Object.entries(data.rolling_correlation).map(([id, vals]) => ({
    id, label: `${id} vs ${data.benchmark}`, color: colorOf(id), points: data.dates.map((t, i) => ({ t, v: vals[i] })),
  })), [data, colorOf]);
  const fmtCorr = useMemo(() => (v: number) => fmtNum(v, 2), []);
  const fmtIdx = useMemo(() => (v: number) => fmtNum(v, 1), []);
  const priceIds = data ? data.metrics.filter((m) => m.quote_type === "price").map((m) => m.id) : [];
  const unit = data?.currency ? data.currency : "native currency";
  const fmtBpAxis = useMemo(() => (v: number) => `${v > 0 ? "+" : ""}${fmtNum(v, 0)} bp`, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Comparison workspace</h1>
          <p className="text-[12px] text-muted">Up to {MAX} instruments from any asset class on a common calendar.</p>
        </div>
        <div className="flex items-center gap-2">
          {saved && <span role="status" className="text-[12px] text-up">Saved to workspace</span>}
          <Button disabled={ids.length < 2 || save.isPending} onClick={() => {
            const name = ids.slice(0, 4).join(" vs ") + (ids.length > 4 ? "…" : "") + ` (${range})`;
            save.mutate(name, { onSuccess: () => { setSaved(name); setTimeout(() => setSaved(null), 2500); } });
          }}>
            <Save className="size-3.5" />Save comparison
          </Button>
        </div>
      </div>

      <Panel>
        <div className="flex flex-wrap items-center gap-2 p-2.5">
          {ids.map((id) => (
            <span key={id} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line-strong bg-panel-2 pr-1 pl-2 text-[12px]">
              <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(id) }} />
              <Link to={`/asset/${id}`} className="font-medium hover:underline">{id}</Link>
              <button aria-label={`Remove ${id}`} onClick={() => setIds(ids.filter((x) => x !== id))}
                className="rounded p-0.5 text-muted hover:bg-panel-3 hover:text-ink"><X className="size-3" /></button>
            </span>
          ))}
          {ids.length < MAX && <InstrumentPicker exclude={ids} onPick={(id) => setIds([...ids, id])} />}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select aria-label="Comparison currency" value={ccy} onChange={(e) => setParam("ccy", e.target.value || null)}
              data-tip="Convert prices with daily FX; returns then include currency moves">
              <option value="">Native currency</option>
              <option value="USD">In USD</option>
              <option value="EUR">In EUR</option>
              <option value="CZK">In CZK</option>
            </Select>
            <Segmented label="Period" value={range} options={RANGES} onChange={setRange} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-2.5 py-2 text-[12px]">
          <span className="text-muted">Presets:</span>
          {presets.map((p) => (
            <button key={p.label} onClick={() => setIds(p.ids)}
              className="rounded-[4px] border border-line px-2 py-0.5 text-ink-2 hover:border-line-strong hover:text-ink">{p.label}</button>
          ))}
        </div>
      </Panel>

      {ids.length === 0 ? (
        <Panel><EmptyState title="No instruments selected">Add one with the search box above, or choose a preset to start from.</EmptyState></Panel>
      ) : error ? <ErrorState error={error} onRetry={() => refetch()} /> : isLoading || !data ? (
        <Skeleton className="h-[420px] w-full" />
      ) : (
        <>
          <div data-tour="compare-chart" className="space-y-3">
            {priceSeries.length > 0 && (
              <Panel
                title={view === "rebased" ? "Normalised performance (start = 100)" : view === "price" ? `Price levels (${unit})`
                  : view === "relative" ? `Relative to ${data.benchmark ?? "benchmark"} (start = 100)` : `Rolling ${data.rolling_window}-day correlation with ${data.benchmark ?? "benchmark"}`}
                subtitle={`${fmtDate(data.start)} – ${fmtDate(data.end)} · ${view === "rolling" ? "daily changes on the aligned calendar" : `prices in ${unit}`}${isFetching ? " · updating…" : ""}`}
                actions={
                  <>
                    {needsBench && (
                      <Select aria-label="Benchmark" value={bench} onChange={(e) => setParam("bench", e.target.value)}>
                        {(view === "relative" ? priceIds : ids).map((i) => <option key={i} value={i}>vs {i}</option>)}
                      </Select>
                    )}
                    {view === "rolling" && (
                      <Select aria-label="Window" value={String(windowDays)} onChange={(e) => setParam("window", e.target.value)}>
                        {WINDOWS.map((w) => <option key={w} value={w}>{w} days</option>)}
                      </Select>
                    )}
                    <Segmented label="Chart view" value={view} options={VIEWS} onChange={(v) => setParam("view", v === "rebased" ? null : v)} />
                  </>
                }>
                {view === "rebased" ? (
                  <TimeChart series={priceSeries} format={fmtIdx} baseline={100} emphasis={emph} height={340}
                    ariaLabel="Normalised performance of selected instruments" />
                ) : view === "price" ? (
                  <PriceGrid data={data} colorOf={colorOf} />
                ) : view === "relative" ? (
                  relSeries.length ? <TimeChart series={relSeries} format={fmtIdx} baseline={100} height={340}
                    ariaLabel={`Performance relative to ${data.benchmark}`} />
                    : <EmptyState title="Pick a price benchmark">Relative performance divides one price series by another; yields are not supported.</EmptyState>
                ) : rollSeries.length ? (
                  <TimeChart series={rollSeries} format={fmtCorr} baseline={0} height={300} ariaLabel={`Rolling correlation with ${data.benchmark}`} />
                ) : <EmptyState title="Not enough overlapping history">Rolling correlation needs at least the window length of shared observations.</EmptyState>}
              </Panel>
            )}
            {yieldSeries.length > 0 && (
              <Panel title="Yield change (basis points from start)" subtitle="Plotted separately - a yield is a rate, not a price">
                <TimeChart series={yieldSeries} format={fmtBpAxis} baseline={0} height={200}
                  ariaLabel="Change in bond yields in basis points" />
              </Panel>
            )}
          </div>
          <div data-tour="compare-metrics" className="space-y-3">
            {data.warnings.length > 0 && (
              <ul className="space-y-1 border border-warn/25 bg-warn/5 px-3 py-2" aria-label="Comparison caveats">
                {data.warnings.map((w) => (
                  <li key={w.code} className="flex gap-2 text-[12px] text-ink-2">
                    <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />{w.message}
                  </li>
                ))}
              </ul>
            )}
            <div className="grid grid-cols-1 gap-3 2xl:grid-cols-12">
              <Panel title="Risk & return" className="2xl:col-span-8" subtitle="Hover a row to highlight its line">
                <MetricsTable metrics={data.metrics} colorOf={colorOf} onHover={setEmph} currency={data.currency ?? null} />
              </Panel>
              <Panel title="Correlation of daily moves" className="2xl:col-span-4" subtitle={data.correlation_basis}>
                <CorrelationMatrix corr={data.correlation} colorOf={colorOf} />
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const fmtPlain = (v: number) => fmtLevel(v);

function PriceGrid({ data, colorOf }: { data: Comparison; colorOf: (id: string) => string }) {
  const metrics = data.metrics.filter((m) => m.quote_type === "price" && data.absolute_series?.[m.id]);
  if (!metrics.length) return <EmptyState title="No price series">Yields are shown in their own panel below.</EmptyState>;
  return (
    <div className="grid grid-cols-1 gap-px bg-line md:grid-cols-2">
      {metrics.map((m) => {
        const vals = data.absolute_series![m.id];
        const series = [{ id: m.id, label: m.id, color: colorOf(m.id), points: data.dates.map((t, i) => ({ t, v: vals[i] })) }];
        return (
          <div key={m.id} className="bg-panel">
            <div className="flex items-baseline justify-between px-3 pt-2 text-[12px]">
              <Link to={`/asset/${m.id}`} className="font-medium text-ink hover:underline">{m.id}</Link>
              <span className="text-muted">{m.currency}{m.currency !== m.native_currency && m.native_currency ? ` (from ${m.native_currency})` : ""}</span>
            </div>
            <TimeChart series={series} format={fmtPlain} height={170} legend={false} ariaLabel={`${m.id} price in ${m.currency}`} />
          </div>
        );
      })}
    </div>
  );
}

function MetricsTable({ metrics, colorOf, onHover, currency }: {
  metrics: CompareMetric[]; colorOf: (id: string) => string; onHover: (id: string | null) => void; currency: string | null;
}) {
  const prices = metrics.filter((m) => m.quote_type === "price");
  const yields = metrics.filter((m) => m.quote_type === "yield");
  const thBase = "px-2 py-1.5 text-[11px] font-medium tracking-wider text-muted uppercase";
  const th = `${thBase} text-right`;
  return (
    <div className="overflow-x-auto">
      {prices.length > 0 && (
        <table className="w-full min-w-[760px] text-[12px]">
          <thead className="border-b border-line">
            <tr>
              <th scope="col" className={clsx(thBase, "pl-3 text-left")}>Instrument</th>
              <th scope="col" className={th}>Start → end</th>
              <th scope="col" className={th}>Total</th>
              <th scope="col" className={th} data-tip="Only shown for periods of one year or more">Ann.</th>
              <th scope="col" className={th}>Volatility</th>
              <th scope="col" className={th}>Max DD</th>
              <th scope="col" className={th}>Best day</th>
              <th scope="col" className={th}>Worst day</th>
              <th scope="col" className={th} data-tip="Annualised (or period) return ÷ annualised volatility">Ret / vol</th>
            </tr>
          </thead>
          <tbody>
            {prices.map((m) => (
              <tr key={m.id} className="border-b border-line/60 hover:bg-panel-2" onMouseEnter={() => onHover(m.id)} onMouseLeave={() => onHover(null)}>
                <td className="px-2 py-1.5 pl-3">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colorOf(m.id) }} />
                    <RowSource sourceId={m.source_id} />
                    <Link to={`/asset/${m.id}`} className="font-medium text-ink hover:underline">{m.id}</Link>
                    <ClassTag cls={m.asset_class} />
                    <span className="text-[11px] text-muted">{m.currency}{m.native_currency && m.native_currency !== m.currency ? ` (from ${m.native_currency})` : ""}</span>
                  </span>
                  {(m.history_note || m.filled_points > 0) && (
                    <span className="block text-[11px] text-warn">
                      {m.history_note ?? `${m.filled_points} gap(s) forward-filled`}
                    </span>
                  )}
                </td>
                <td className="num px-2 text-right text-ink-2">{fmtLevel(m.start_value)} → {fmtLevel(m.end_value)}</td>
                <td className="px-2 text-right"><Delta value={m.total_return} /></td>
                <td className="px-2 text-right">{m.annualised_return !== null && m.annualised_return !== undefined ? <Delta value={m.annualised_return} /> : <span className="text-muted">n/a</span>}</td>
                <td className="num px-2 text-right text-ink-2">{fmtPct(m.volatility, 1, false)}</td>
                <td className="px-2 text-right"><Delta value={m.max_drawdown} digits={1} /></td>
                <td className="px-2 text-right"><Delta value={m.best_day} digits={1} /></td>
                <td className="px-2 text-right"><Delta value={m.worst_day} digits={1} /></td>
                <td className="num px-2 text-right text-ink">{fmtNum(m.return_to_vol, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {yields.length > 0 && (
        <table className="w-full min-w-[560px] border-t border-line text-[12px]">
          <thead className="border-b border-line">
            <tr>
              <th scope="col" className={clsx(thBase, "pl-3 text-left")}>Yield</th>
              <th scope="col" className={th}>Start → end</th>
              <th scope="col" className={th}>Change</th>
              <th scope="col" className={th}>High–low range</th>
              <th scope="col" className={th}>Volatility</th>
            </tr>
          </thead>
          <tbody>
            {yields.map((m) => (
              <tr key={m.id} className="border-b border-line/60">
                <td className="px-2 py-1.5 pl-3">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(m.id) }} />
                    <Link to={`/asset/${m.id}`} className="font-medium text-ink hover:underline">{m.id}</Link>
                    <ClassTag cls="rate" />
                  </span>
                </td>
                <td className="num px-2 text-right text-ink-2">{fmtLevel(m.start_value, "yield")} → {fmtLevel(m.end_value, "yield")}</td>
                <td className="px-2 text-right"><Delta value={m.change_bp} quoteType="yield" /></td>
                <td className="num px-2 text-right text-ink-2">{m.range_bp !== null && m.range_bp !== undefined ? `${fmtNum(m.range_bp, 0)} bp` : "—"}</td>
                <td className="num px-2 text-right text-ink-2">{m.volatility_bp !== null && m.volatility_bp !== undefined ? `${fmtNum(m.volatility_bp, 0)} bp` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="px-3 py-1.5 text-[12px] text-muted">
        Returns use closing prices {currency ? `converted to ${currency} with daily FX (so they include currency moves)` : "in each instrument's own currency"}, without dividends. Yield changes and yield volatility (annualised) are in basis points; 1 bp = 0.01 percentage points.
      </p>
    </div>
  );
}

function corrColor(v: number | null): React.CSSProperties {
  if (v === null) return {};
  const a = Math.min(1, Math.abs(v)) * 0.6;
  return { backgroundColor: v >= 0 ? `rgb(57 135 229 / ${a})` : `rgb(217 89 38 / ${a})` };
}

function CorrelationMatrix({ corr, colorOf }: { corr: Record<string, Record<string, number | null>>; colorOf: (id: string) => string }) {
  const keys = Object.keys(corr);
  if (keys.length < 2) return <p className="p-3 text-[12px] text-muted">Add at least two instruments.</p>;
  return (
    <div className="overflow-x-auto p-3">
      <table className="text-[12px]">
        <thead>
          <tr>
            <th />
            {keys.map((k) => (
              <th key={k} scope="col" className="px-1 pb-1 text-center font-medium text-ink-2">
                <span className="mx-auto mb-0.5 block h-0.5 w-4 rounded" style={{ background: colorOf(k) }} />{k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((r) => (
            <tr key={r}>
              <th scope="row" className="pr-2 text-right font-medium text-ink-2">{r}</th>
              {keys.map((c) => {
                const v = corr[r][c];
                return (
                  <td key={c} className="num h-8 w-12 border border-panel text-center text-ink" style={corrColor(v)}
                    data-tip={`${r} vs ${c}: ${v === null ? "insufficient overlap" : fmtNum(v, 2)}`}>
                    {v === null ? "—" : fmtNum(v, 2)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
        <span>−1</span>
        <span aria-hidden className="h-2 w-28 rounded-sm" style={{ background: "linear-gradient(90deg, rgb(217 89 38 / .6), #383835 50%, rgb(57 135 229 / .6))" }} />
        <span>+1</span>
        <span className="ml-2">Lower = more diversifying</span>
      </div>
    </div>
  );
}
