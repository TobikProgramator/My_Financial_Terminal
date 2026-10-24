import { Search } from "lucide-react";
import { useDeferredValue } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AddToWatchlist } from "@/components/AddToWatchlist";
import { Sparkline } from "@/components/charts/Sparkline";
import { ClassTag, Delta, ErrorState, LoadingRows, Panel, RowSource, Segmented, SortHeader } from "@/components/ui";
import { fmtCompact, fmtLevel, fmtNum, fmtPct } from "@/lib/format";
import { useInstruments } from "@/lib/hooks";
import { useCurrency } from "@/features/currency/CurrencyContext";

const CLASSES = [
  { value: "all", label: "All" }, { value: "index", label: "Indices" }, { value: "equity", label: "Stocks" },
  { value: "etf", label: "ETFs" }, { value: "crypto", label: "Crypto" }, { value: "commodity", label: "Commodities" },
  { value: "fx", label: "FX" }, { value: "rate", label: "Rates" },
];
const REGIONS = [
  { value: "all", label: "All regions" }, { value: "US", label: "US" }, { value: "EU", label: "Europe" },
  { value: "CZ", label: "Czechia" }, { value: "APAC", label: "Asia-Pac" }, { value: "GLOBAL", label: "Global" },
];

export function ExplorerPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { format, currency } = useCurrency();
  const cls = params.get("class") ?? "all";
  const region = params.get("region") ?? "all";
  const sort = params.get("sort") ?? "default";
  const order = (params.get("order") as "asc" | "desc") ?? "desc";
  const q = params.get("q") ?? "";
  const dq = useDeferredValue(q);
  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(params);
    if (v === null || v === "" || v === "all") n.delete(k); else n.set(k, v);
    setParams(n, { replace: true });
  };
  const onSort = (k: string) => {
    const n = new URLSearchParams(params);
    if (sort === k) n.set("order", order === "desc" ? "asc" : "desc");
    else { n.set("sort", k); n.set("order", k === "name" ? "asc" : "desc"); }
    setParams(n, { replace: true });
  };
  const { data, error, isLoading, refetch, isFetching } = useInstruments({
    q: dq || undefined, asset_class: cls === "all" ? undefined : cls, region: region === "all" ? undefined : region,
    sort, order,
  });
  const items = data?.items ?? [];
  const sh = { sort, order, onSort };
  const showFundamentals = cls === "all" || cls === "equity";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Market explorer</h1>
          <p className="text-[12px] text-muted">Every supported instrument with comparable metrics. Click a row to research it.</p>
        </div>
      </div>
      <Panel
        title={`${items.length} instruments${isFetching ? " · updating…" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search aria-hidden className="pointer-events-none absolute top-1.5 left-2 size-3.5 text-muted" />
              <input value={q} onChange={(e) => set("q", e.target.value)} placeholder="Filter name, ticker, sector…"
                aria-label="Filter instruments"
                className="h-7 w-56 rounded-[6px] border border-line bg-bg pr-2 pl-7 text-[12px] outline-none focus:border-accent" />
            </label>
            <select aria-label="Region" value={region} onChange={(e) => set("region", e.target.value)}
              className="h-7 rounded-[6px] border border-line bg-bg px-1.5 text-[12px]">
              {REGIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        }
      >
        <div className="border-b border-line px-3 py-2">
          <Segmented label="Asset class" options={CLASSES} value={cls} onChange={(v) => set("class", v)} />
        </div>
        {error ? <ErrorState error={error} onRetry={() => refetch()} /> : isLoading ? <LoadingRows rows={12} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-[12px]">
              <thead className="border-b border-line">
                <tr>
                  <SortHeader label="Instrument" k="name" align="left" {...sh} />
                  <th scope="col" className="px-2 py-1.5 text-left text-[11px] font-medium tracking-wider text-muted uppercase">Class</th>
                  <SortHeader label={`Last (${currency})`} k="last" {...sh} />
                  <SortHeader label="1D" k="perf.1D" {...sh} tip="Yields: change in bp" />
                  <SortHeader label="1W" k="perf.1W" {...sh} />
                  <SortHeader label="1M" k="perf.1M" {...sh} />
                  <SortHeader label="YTD" k="perf.YTD" {...sh} />
                  <SortHeader label="1Y" k="perf.1Y" {...sh} />
                  <SortHeader label="Vol 1Y" k="vol_1y" {...sh} tip="Annualised volatility of daily changes (yields: bp)" />
                  {showFundamentals && <SortHeader label="Mkt cap" k="market_cap" {...sh} tip="Converted to active currency" />}
                  {showFundamentals && <SortHeader label="P/E" k="pe_ttm" {...sh} tip="Price / trailing 12-month EPS; stocks only" />}
                  {showFundamentals && <SortHeader label="Div yld" k="dividend_yield" {...sh} />}
                  <th scope="col" className="px-2 py-1.5 text-right text-[11px] font-medium tracking-wider text-muted uppercase">3M</th>
                  <th scope="col"><span className="sr-only">Watchlist</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} onClick={() => navigate(`/asset/${r.id}`)} className="cursor-pointer border-b border-line/60 hover:bg-panel-2">
                    <td className="max-w-[360px] px-2 py-1 pl-3">
                      <Link to={`/asset/${r.id}`} onClick={(e) => e.stopPropagation()} className="block truncate"
                        title={[r.exchange, r.sector, r.currency].filter(Boolean).join(" · ")}>
                        <RowSource sourceId={r.source_id} className="mr-1.5" /><span className="font-medium text-ink">{r.symbol}</span>
                        <span className="ml-2 text-ink-2">{r.name}</span>
                        <span className="ml-2 text-[12px] text-muted">{[r.sector ?? r.exchange, r.currency].filter(Boolean).join(" · ")}</span>
                      </Link>
                    </td>
                    <td className="px-2"><ClassTag cls={r.asset_class} /></td>
                    <td className="num px-2 text-right text-ink">
                      {r.quote_type === "yield" ? fmtLevel(r.last, "yield") : format(r.last, r.currency, "price", { showSymbol: false })}
                    </td>
                    {(["1D", "1W", "1M", "YTD", "1Y"] as const).map((p) => (
                      <td key={p} className="px-2 text-right"><Delta value={r.perf[p]} quoteType={r.quote_type} /></td>
                    ))}
                    <td className="num px-2 text-right text-ink-2">
                      {r.quote_type === "yield" ? (r.vol_1y !== null ? `${fmtNum(r.vol_1y, 0)} bp` : "—") : fmtPct(r.vol_1y, 1, false)}
                    </td>
                    {showFundamentals && (
                      <td className="num px-2 text-right text-ink-2">
                        {r.market_cap ? format(r.market_cap, r.currency, "price", { compact: true }) : "—"}
                      </td>
                    )}
                    {showFundamentals && <td className="num px-2 text-right text-ink-2">{r.pe_ttm ? `${fmtNum(r.pe_ttm, 1)}x` : "—"}</td>}
                    {showFundamentals && <td className="num px-2 text-right text-ink-2">{r.dividend_yield ? fmtPct(r.dividend_yield, 1, false) : "—"}</td>}
                    <td className="px-2"><Sparkline values={r.spark} width={72} height={20} /></td>
                    <td className="pr-2" onClick={(e) => e.stopPropagation()}><AddToWatchlist instrumentId={r.id} compact /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length === 0 && <p className="p-6 text-center text-[13px] text-muted">No instruments match these filters.</p>}
          </div>
        )}
      </Panel>
    </div>
  );
}
