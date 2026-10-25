import { Bookmark, Columns3, Search, X } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AddToWatchlist } from "@/components/AddToWatchlist";
import { Sparkline } from "@/components/charts/Sparkline";
import { Button, CheckItem, ClassTag, Delta, EmptyState, ErrorState, fieldClass, LoadingRows, MenuLabel, Panel, Popover, RowSource, Segmented, Select, SortHeader } from "@/components/ui";
import { KEYS, storage } from "@/lib/storage";
import { fmtNum, fmtPct } from "@/lib/format";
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

type ColId = "class" | "1D" | "1W" | "1M" | "3M" | "YTD" | "1Y" | "3Y" | "vol" | "mktcap" | "pe" | "divyld" | "spark";
const COLUMNS: { id: ColId; label: string; group: string }[] = [
  { id: "class", label: "Asset class", group: "Identity" },
  { id: "1D", label: "1 day", group: "Performance" }, { id: "1W", label: "1 week", group: "Performance" },
  { id: "1M", label: "1 month", group: "Performance" }, { id: "3M", label: "3 months", group: "Performance" },
  { id: "YTD", label: "Year to date", group: "Performance" }, { id: "1Y", label: "1 year", group: "Performance" },
  { id: "3Y", label: "3 years", group: "Performance" },
  { id: "vol", label: "Volatility 1Y", group: "Risk" },
  { id: "mktcap", label: "Market cap", group: "Valuation" }, { id: "pe", label: "P/E", group: "Valuation" },
  { id: "divyld", label: "Dividend yield", group: "Valuation" },
  { id: "spark", label: "3-month trend", group: "Chart" },
];
const DEFAULT_COLS: ColId[] = ["class", "1D", "1W", "1M", "YTD", "1Y", "vol", "mktcap", "pe", "divyld", "spark"];
const PERF_COLS = ["1D", "1W", "1M", "3M", "YTD", "1Y", "3Y"] as const;
interface SavedView { name: string; query: string; columns: ColId[] }

export function ExplorerPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { format, formatQuote, currency } = useCurrency();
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
  const [cols, setCols] = useState<ColId[]>(() => {
    const saved = storage.get<ColId[]>(KEYS.explorerColumns, DEFAULT_COLS);
    return Array.isArray(saved) ? saved.filter((c) => COLUMNS.some((x) => x.id === c)) : DEFAULT_COLS;
  });
  const saveCols = (next: ColId[]) => { setCols(next); storage.set(KEYS.explorerColumns, next); };
  const toggleCol = (c: ColId) => saveCols(cols.includes(c) ? cols.filter((x) => x !== c) : COLUMNS.map((x) => x.id).filter((x) => x === c || cols.includes(x)));
  const [views, setViews] = useState<SavedView[]>(() => storage.get<SavedView[]>(KEYS.explorerViews, []));
  const [viewName, setViewName] = useState("");
  const saveViews = (next: SavedView[]) => { setViews(next); storage.set(KEYS.explorerViews, next); };
  const applyView = (v: SavedView) => { setParams(new URLSearchParams(v.query), { replace: true }); saveCols(v.columns); };
  const show = (c: ColId) => cols.includes(c);
  const filtered = cls !== "all" || region !== "all" || q !== "";
  const sh = { sort, order, onSort };
  // valuation metrics exist for stocks (and market cap for crypto); hide them where every row would be "—"
  const showFundamentals = cls === "all" || cls === "equity" || cls === "crypto";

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
                aria-label="Filter instruments" className={`${fieldClass} w-56 pl-7`} />
            </label>
            <Select aria-label="Region" value={region} onChange={(e) => set("region", e.target.value)}>
              {REGIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
            <Popover label="Columns" icon={<Columns3 aria-hidden className="size-3.5" />} width="w-56">
              {["Identity", "Performance", "Risk", "Valuation", "Chart"].map((g) => (
                <div key={g}>
                  <MenuLabel>{g}</MenuLabel>
                  {COLUMNS.filter((c) => c.group === g).map((c) => (
                    <CheckItem key={c.id} label={c.label} checked={show(c.id)} onChange={() => toggleCol(c.id)}
                      hint={c.group === "Valuation" && !showFundamentals ? "n/a here" : undefined} />
                  ))}
                </div>
              ))}
              <button onClick={() => saveCols(DEFAULT_COLS)} className="mt-1 w-full rounded-[4px] px-1.5 py-1 text-left text-[12px] text-ink-2 hover:bg-panel-3 hover:text-ink">Reset to default</button>
            </Popover>
            <Popover label="Views" icon={<Bookmark aria-hidden className="size-3.5" />} width="w-64">
              <MenuLabel>Saved filters and columns</MenuLabel>
              {views.length === 0 && <p className="px-1.5 py-1 text-[12px] text-muted">None yet. Save the current filters below.</p>}
              {views.map((v) => (
                <div key={v.name} className="flex items-center gap-1 rounded-[4px] hover:bg-panel-3">
                  <button onClick={() => applyView(v)} className="min-w-0 flex-1 truncate px-1.5 py-1 text-left text-[13px] text-ink">{v.name}</button>
                  <button aria-label={`Delete view ${v.name}`} onClick={() => saveViews(views.filter((x) => x.name !== v.name))}
                    className="rounded p-1 text-muted hover:text-ink"><X className="size-3" /></button>
                </div>
              ))}
              <form className="mt-1.5 flex gap-1 border-t border-line pt-1.5" onSubmit={(e) => {
                e.preventDefault();
                const name = viewName.trim();
                if (!name) return;
                saveViews([...views.filter((v) => v.name !== name), { name, query: params.toString(), columns: cols }]);
                setViewName("");
              }}>
                <input value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="Name this view" maxLength={40}
                  aria-label="View name" className={`${fieldClass} min-w-0 flex-1`} />
                <Button type="submit" disabled={!viewName.trim()}>Save</Button>
              </form>
            </Popover>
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
                  {show("class") && <th scope="col" className="px-2 py-1.5 text-left text-[11px] font-medium tracking-wider text-muted uppercase">Class</th>}
                  <SortHeader label="Last" k="last" {...sh} tip={`Converted to ${currency} at the latest FX rate where an FX series exists; otherwise native currency. Sorting uses native values.`} />
                  {PERF_COLS.filter((p) => show(p)).map((p) => (
                    <SortHeader key={p} label={p} k={`perf.${p}`} {...sh} tip={p === "1D" ? "Yields: change in bp" : undefined} />
                  ))}
                  {show("vol") && <SortHeader label="Vol 1Y" k="vol_1y" {...sh} tip="Annualised volatility of daily changes (yields: bp)" />}
                  {showFundamentals && show("mktcap") && <SortHeader label="Mkt cap" k="market_cap" {...sh} tip={`Converted to ${currency} at the latest FX rate`} />}
                  {showFundamentals && show("pe") && <SortHeader label="P/E" k="pe_ttm" {...sh} tip="Price / trailing 12-month EPS; stocks only" />}
                  {showFundamentals && show("divyld") && <SortHeader label="Div yld" k="dividend_yield" {...sh} />}
                  {show("spark") && <th scope="col" className="px-2 py-1.5 text-right text-[11px] font-medium tracking-wider text-muted uppercase">3M trend</th>}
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
                    {show("class") && <td className="px-2"><ClassTag cls={r.asset_class} /></td>}
                    <td className="num px-2 text-right whitespace-nowrap text-ink">
                      {formatQuote(r.last, r)}
                    </td>
                    {PERF_COLS.filter((p) => show(p)).map((p) => (
                      <td key={p} className="px-2 text-right"><Delta value={r.perf[p]} quoteType={r.quote_type} /></td>
                    ))}
                    {show("vol") && (
                      <td className="num px-2 text-right text-ink-2">
                        {r.quote_type === "yield" ? (r.vol_1y !== null ? `${fmtNum(r.vol_1y, 0)} bp` : "—") : fmtPct(r.vol_1y, 1, false)}
                      </td>
                    )}
                    {showFundamentals && show("mktcap") && (
                      <td className="num px-2 text-right text-ink-2">
                        {r.market_cap ? format(r.market_cap, r.currency, "price", { compact: true }) : "—"}
                      </td>
                    )}
                    {showFundamentals && show("pe") && <td className="num px-2 text-right text-ink-2">{r.pe_ttm ? `${fmtNum(r.pe_ttm, 1)}x` : "—"}</td>}
                    {showFundamentals && show("divyld") && <td className="num px-2 text-right text-ink-2">{r.dividend_yield ? fmtPct(r.dividend_yield, 1, false) : "—"}</td>}
                    {show("spark") && <td className="px-2"><Sparkline values={r.spark} width={72} height={20} /></td>}
                    <td className="pr-2" onClick={(e) => e.stopPropagation()}><AddToWatchlist instrumentId={r.id} compact /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {items.length === 0 && (
              <EmptyState title="No instruments match these filters"
                action={filtered ? <Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button> : undefined} />
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
