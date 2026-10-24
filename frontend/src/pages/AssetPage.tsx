import { CandlestickChart, GitCompareArrows, LineChart, NotebookPen } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AddToWatchlist } from "@/components/AddToWatchlist";
import { PriceChart, type ChartStyle } from "@/components/charts/PriceChart";
import { Sparkline } from "@/components/charts/Sparkline";
import { ImportanceDots, KindIcon } from "@/components/MarketBits";
import { Button, ClassTag, Delta, DemoTag, ErrorState, LoadingRows, Panel, Segmented, Skeleton, SourceBadge, Stat } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import {
  fmtBp, fmtCompact, fmtDate, fmtDateTime, fmtInt, fmtLevel, fmtNum, fmtPct,
} from "@/lib/format";
import { useHistory, useInstrument, useInvalidatingMutation } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import type { InstrumentDetail } from "@/lib/types";

const RANGES = ["1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y"] as const;
const PERF_PERIODS = ["1D", "1W", "1M", "3M", "YTD", "1Y", "3Y"] as const;

export function AssetPage() {
  const { id = "" } = useParams();
  const iid = id.toUpperCase();
  const { data: d, error, isLoading, refetch } = useInstrument(iid);
  const [range, setRange] = useState<string>("1Y");
  const [style, setStyle] = useState<ChartStyle>(() => storage.get<ChartStyle>(KEYS.chartStyle, "area"));
  const hist = useHistory(iid, range);

  if (error) {
    return error instanceof ApiError && error.status === 404 ? (
      <Panel title="Not found"><div className="p-8 text-center text-[13px] text-ink-2">
        No instrument “{iid}” in the dataset. <Link to="/markets" className="text-accent">Browse markets</Link>.
      </div></Panel>
    ) : <ErrorState error={error} onRetry={() => refetch()} />;
  }
  if (isLoading || !d) return <AssetSkeleton />;

  const bench = (d.stats.beta_benchmark as string) ?? (d.asset_class === "rate" ? "US10Y" : "SPX");
  const compareIds = [d.id, bench !== d.id ? bench : "SPX"].join(",");
  const isYield = d.quote_type === "yield";

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-3 border border-line bg-panel px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[19px] font-semibold tracking-tight">{d.symbol}</h1>
            <span className="text-[14px] text-ink-2">{d.name}</span>
            <ClassTag cls={d.asset_class} />
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">
            {[d.exchange, d.sector, d.country, isYield ? "Yield, % p.a." : `Quoted in ${d.currency}`,
              d.calendar === "daily" ? "Trades 7 days a week" : null].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="num text-[26px] leading-none font-medium text-ink">{fmtLevel(d.last, d.quote_type)}</span>
            {!isYield && <span className="text-[12px] text-muted">{d.currency}</span>}
            <span className="num text-[14px]">
              {isYield ? <Delta value={d.perf["1D"]} quoteType="yield" icon /> : (
                <>
                  {d.change_1d_abs !== null && d.change_1d_abs !== undefined && (
                    <span className={`num mr-2 ${d.change_1d_abs > 0 ? "text-up" : d.change_1d_abs < 0 ? "text-down" : "text-flat"}`}>
                      {d.change_1d_abs > 0 ? "+" : d.change_1d_abs < 0 ? "−" : ""}{fmtLevel(Math.abs(d.change_1d_abs))}
                    </span>
                  )}
                  <Delta value={d.perf["1D"]} icon />
                </>
              )}
            </span>
            <span className="text-[11.5px] text-muted">Close {fmtDate(d.as_of)}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            <AddToWatchlist instrumentId={d.id} />
            <Link to={`/compare?ids=${compareIds}&range=1Y`}>
              <Button><GitCompareArrows className="size-3.5" />Compare</Button>
            </Link>
          </div>
          <SourceBadge p={d.provenance} />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="space-y-3 xl:col-span-8">
          <Panel
            tour="asset-chart"
            title={isYield ? "Yield history" : "Price history"}
            actions={
              <>
                {!isYield && (
                  <Segmented label="Chart style" size="xs" value={style}
                    options={[{ value: "area", label: "Line" }, { value: "candles", label: "Candles" }]}
                    onChange={(v) => { setStyle(v); storage.set(KEYS.chartStyle, v); }} />
                )}
                <Segmented label="Range" value={range} options={RANGES} onChange={setRange} />
              </>
            }
          >
            {hist.error ? <ErrorState error={hist.error} compact onRetry={() => hist.refetch()} /> :
              !hist.data ? <Skeleton className="m-3 h-[340px]" /> : hist.data.bars.length < 2 ? (
                <p className="p-8 text-center text-[12.5px] text-muted">No price history available for this range.</p>
              ) : (
                <>
                  <PriceChart bars={hist.data.bars} quoteType={d.quote_type} style={style} currency={d.currency} />
                  <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-3 py-1.5 text-[11.5px] text-muted">
                    <span>{range} change <Delta value={hist.data.change} quoteType={d.quote_type} className="ml-1" /></span>
                    <span>High <span className="num text-ink">{fmtLevel(hist.data.high, d.quote_type)}</span></span>
                    <span>Low <span className="num text-ink">{fmtLevel(hist.data.low, d.quote_type)}</span></span>
                    <span>{hist.data.bars.length} observations</span>
                    {hist.data.truncated && <span className="text-warn">History starts after the range begins</span>}
                    <span className="ml-auto inline-flex items-center gap-1">
                      {style === "candles" && !isYield ? <CandlestickChart className="size-3" /> : <LineChart className="size-3" />}
                      Drag to pan · pinch to zoom
                    </span>
                  </div>
                </>
              )}
          </Panel>
          <Panel title="Performance">
            <div className="grid grid-cols-4 gap-px bg-line sm:grid-cols-7">
              {PERF_PERIODS.map((p) => (
                <div key={p} className="bg-panel px-3 py-2">
                  <div className="text-[10.5px] tracking-wider text-muted uppercase">{p}</div>
                  <Delta value={d.perf[p]} quoteType={d.quote_type} className="mt-0.5 text-[13.5px]" />
                </div>
              ))}
            </div>
          </Panel>
          {d.description && (
            <Panel title="About">
              <p className="px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2">{d.description}</p>
            </Panel>
          )}
        </div>
        <div className="xl:col-span-4">
          <StatsPanel d={d} />
        </div>
      </div>

      <div data-tour="asset-context" className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-4">
        <Panel title="Related intelligence">
          {d.news.length === 0 ? <p className="p-3 text-[12px] text-muted">No items mention this instrument.</p> : (
            <ul className="divide-y divide-line">
              {d.news.map((n) => (
                <li key={n.id}>
                  <Link to={`/intelligence?item=${n.id}`} className="block px-3 py-2 hover:bg-panel-2">
                    <p className="text-[12.5px] leading-snug text-ink">{n.headline}</p>
                    <p className="mt-0.5 text-[10.5px] text-muted">{fmtDateTime(n.published_at)} · <span className="text-demo">simulated</span></p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Upcoming events">
          {d.events.length === 0 ? <p className="p-3 text-[12px] text-muted">No scheduled events linked to this instrument.</p> : (
            <ul className="divide-y divide-line">
              {d.events.map((e) => (
                <li key={e.id} className="flex items-center gap-2 px-3 py-2 text-[12px]">
                  <KindIcon kind={e.kind as never} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-ink">{e.title}</p>
                    <p className="num text-[10.5px] text-muted">{fmtDateTime(e.scheduled_at)}</p>
                  </div>
                  <ImportanceDots n={e.importance} />
                </li>
              ))}
            </ul>
          )}
          <Link to="/calendar" className="block border-t border-line px-3 py-1.5 text-[11.5px] text-ink-2 hover:text-ink">Full calendar →</Link>
        </Panel>
        <Panel title="Related instruments">
          <ul className="divide-y divide-line">
            {d.related.map((r) => (
              <li key={r.id}>
                <Link to={`/asset/${r.id}`} className="flex items-center gap-2 px-3 py-1.5 text-[12px] hover:bg-panel-2">
                  <span className="w-14 shrink-0 font-medium text-ink">{r.symbol}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-2">{r.name}</span>
                  <Sparkline values={r.spark} width={48} height={16} />
                  <Delta value={r.perf["1M"]} quoteType={r.quote_type} className="w-16 text-right" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="border-t border-line px-3 py-1.5 text-[10.5px] text-muted">Change: 1 month</p>
        </Panel>
        <NotesPanel d={d} />
      </div>
    </div>
  );
}

function row(label: string, value: React.ReactNode, tip?: string) {
  return <Stat key={label} label={label} value={value} tip={tip} />;
}

function StatsPanel({ d }: { d: InstrumentDetail }) {
  const s = d.stats;
  const f = d.fundamentals;
  const p = d.profile as Record<string, unknown>;
  const isYield = d.quote_type === "yield";
  const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : null);
  const risk = isYield ? [
    row("52W high", fmtLevel(n("high_52w"), "yield")),
    row("52W low", fmtLevel(n("low_52w"), "yield")),
    row("Vol 3M", n("vol_3m") !== null ? `${fmtNum(n("vol_3m"), 0)} bp` : "—", "Annualised volatility of daily changes, basis points"),
    row("Vol 1Y", n("vol_1y") !== null ? `${fmtNum(n("vol_1y"), 0)} bp` : "—"),
    row("1D move (z)", fmtNum(n("zscore_1d"), 1), "Last daily change in standard deviations of the prior 60 sessions"),
    row("History since", fmtDate(s.first_date as string)),
  ] : [
    row("52W high", fmtLevel(n("high_52w"))),
    row("52W low", fmtLevel(n("low_52w"))),
    row("From 52W high", fmtPct(n("from_52w_high"), 1)),
    row("Vol 3M", fmtPct(n("vol_3m"), 1, false), "Annualised volatility of daily log returns"),
    row("Vol 1Y", fmtPct(n("vol_1y"), 1, false)),
    row("Max DD 1Y", fmtPct(n("max_drawdown_1y"), 1), "Largest peak-to-trough decline in the last year"),
    row("Max DD (all)", fmtPct(n("max_drawdown_all"), 1),
      Array.isArray(s.max_drawdown_all_dates) ? `Peak ${fmtDate(s.max_drawdown_all_dates[0])} → trough ${fmtDate(s.max_drawdown_all_dates[1])}` : undefined),
    ...(n("beta_1y") !== null ? [row(`Beta vs ${s.beta_benchmark}`, fmtNum(n("beta_1y"), 2), "1-year daily-return beta versus the benchmark")] : []),
    row("1D move (z)", fmtNum(n("zscore_1d"), 1), "Last daily change in standard deviations of the prior 60 sessions"),
    ...(n("avg_volume_1m") !== null ? [row("Avg vol 1M", fmtCompact(n("avg_volume_1m")))] : []),
  ];

  let profile: React.ReactNode[] = [];
  let profileTitle = "Profile";
  switch (d.asset_class) {
    case "equity":
      profileTitle = "Valuation & fundamentals";
      profile = [
        row("Market cap", fmtCompact(f.market_cap, d.currency), "Latest price × shares outstanding"),
        row("P/E (TTM)", f.pe_ttm ? `${fmtNum(f.pe_ttm, 1)}x` : "n/m", "Latest price ÷ trailing 12-month EPS"),
        row("P/S (TTM)", f.ps_ttm ? `${fmtNum(f.ps_ttm, 1)}x` : "—"),
        row("Dividend yield", f.dividend_yield ? fmtPct(f.dividend_yield, 2, false) : "—", "Annual dividend per share ÷ latest price"),
        row("EPS (TTM)", `${fmtNum(f.eps_ttm, 2)} ${d.currency}`),
        row("Revenue (TTM)", fmtCompact(f.revenue_ttm, d.currency)),
        row("Revenue growth", fmtPct(f.revenue_growth, 1)),
        row("Net margin", fmtPct(f.net_margin, 1, false)),
        row("Industry", String(p.industry ?? "—")),
        row("Headquarters", String(p.hq ?? "—")),
        row("Employees", fmtInt(p.employees as number)),
        row("Next earnings", fmtDate(p.next_earnings as string)),
      ];
      break;
    case "etf":
      profileTitle = "Fund profile";
      profile = [
        row("Expense ratio", fmtPct(p.expense_ratio as number, 2, false)),
        row("AUM", fmtCompact(f.aum, d.currency)),
        row("Tracks", String(p.tracks ?? "—")),
        row("Holdings", fmtInt(p.holdings as number)),
        row("Domicile", String(p.domicile ?? "—")),
        row("Distribution", String(p.distribution ?? "—")),
        ...(p.duration_years ? [row("Duration", `${p.duration_years} yrs`, "Approximate price sensitivity to a 1-point move in yields")] : []),
      ];
      break;
    case "crypto":
      profileTitle = "Network";
      profile = [
        row("Market cap", fmtCompact(f.market_cap, "USD"), "Latest price × circulating supply"),
        row("Circulating", fmtCompact(f.circulating_supply)),
        row("Max supply", f.max_supply ? fmtCompact(f.max_supply) : "Uncapped"),
        row("Consensus", String(p.consensus ?? "—")),
        row("Launched", String(p.launched ?? "—")),
      ];
      break;
    case "index":
      profileTitle = "Index profile";
      profile = [
        row("Constituents", fmtInt(p.constituents as number)),
        row("Methodology", String(p.methodology ?? "—")),
      ];
      break;
    case "commodity":
      profileTitle = "Contract";
      profile = [
        row("Unit", String(p.unit ?? "—")),
        row("Benchmark", String(p.benchmark ?? "—")),
        row("Segment", String(p.segment ?? "—")),
      ];
      break;
    case "fx":
      profileTitle = "Currency pair";
      profile = [
        row("Base / quote", `${p.base} / ${p.quote}`, `Price of 1 ${p.base} in ${p.quote}`),
        row("Central banks", (p.central_banks as string[] | undefined)?.join(", ") ?? "—"),
        ...(p.cross_of ? [row("Derived from", (p.cross_of as string[]).join(" ÷ "))] : []),
      ];
      break;
    case "rate":
      profileTitle = "Bond";
      profile = [
        row("Issuer", String(p.issuer ?? "—")),
        row("Maturity", `${p.maturity_years} years`),
        row("Quoted as", "Yield, % p.a."),
        row("1M change", fmtBp(d.perf["1M"])),
      ];
      break;
  }
  const drivers = p.drivers as string[] | undefined;
  const members = p.members as string[] | undefined;

  return (
    <div data-tour="asset-stats" className="space-y-3">
      <Panel title={profileTitle} actions={<DemoTag />}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-3">{profile}</dl>
        {drivers && (
          <div className="border-t border-line px-3 py-2">
            <p className="text-[10.5px] tracking-wider text-muted uppercase">Typical drivers</p>
            <ul className="mt-1 flex flex-wrap gap-1">
              {drivers.map((x) => <li key={x} className="rounded-[3px] bg-panel-3 px-1.5 py-0.5 text-[11px] text-ink-2">{x}</li>)}
            </ul>
          </div>
        )}
        {members && members.length > 0 && (
          <div className="border-t border-line px-3 py-2">
            <p className="text-[10.5px] tracking-wider text-muted uppercase">Members in this dataset</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {members.map((m) => <Link key={m} to={`/asset/${m}`} className="rounded-[3px] bg-panel-3 px-1.5 py-0.5 text-[11px] text-ink hover:bg-line-strong">{m}</Link>)}
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Risk & trading statistics">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-3">{risk}</dl>
        <p className="border-t border-line px-3 py-1.5 text-[10.5px] text-muted">
          {d.calendar === "daily" ? "Annualised with 365 periods (7-day market)." : "Annualised with 252 trading days."} Computed from {fmtInt(n("observations"))} daily observations.
        </p>
      </Panel>
    </div>
  );
}

function NotesPanel({ d }: { d: InstrumentDetail }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const create = useInvalidatingMutation(
    () => api.createNote({ title: title.trim(), body, instrument_id: d.id }), [["instrument", d.id], ["notes"]]);
  return (
    <Panel title="Research notes" actions={<NotebookPen aria-hidden className="size-3.5 text-muted" />}>
      {d.notes.length > 0 && (
        <ul className="divide-y divide-line">
          {d.notes.map((n) => (
            <li key={n.id} className="px-3 py-2">
              <p className="text-[12.5px] font-medium text-ink">{n.title}</p>
              <p className="mt-0.5 line-clamp-3 text-[12px] whitespace-pre-line text-ink-2">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-1.5 border-t border-line p-3" onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) create.mutate(undefined, { onSuccess: () => { setTitle(""); setBody(""); } });
      }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`New note on ${d.symbol}…`} maxLength={120}
          aria-label="Note title" className="h-7 w-full rounded-[3px] border border-line bg-bg px-2 text-[12px] outline-none focus:border-accent" />
        {title && (
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Thesis, levels to watch, open questions…"
            aria-label="Note body" className="w-full rounded-[3px] border border-line bg-bg px-2 py-1 text-[12px] outline-none focus:border-accent" />
        )}
        <div className="flex items-center justify-between">
          <Link to="/workspace" className="text-[11px] text-muted hover:text-ink">All notes →</Link>
          <Button type="submit" disabled={!title.trim() || create.isPending}>Save note</Button>
        </div>
      </form>
    </Panel>
  );
}

function AssetSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Skeleton className="h-[400px] xl:col-span-8" />
        <div className="xl:col-span-4"><LoadingRows rows={10} /></div>
      </div>
    </div>
  );
}
