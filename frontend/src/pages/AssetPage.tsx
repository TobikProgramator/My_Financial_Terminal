import clsx from "clsx";
import { GitCompareArrows } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AddToWatchlist } from "@/components/AddToWatchlist";
import { OVERLAY_COLORS, type ChartType } from "@/components/charts/PriceChart";
import { Sparkline } from "@/components/charts/Sparkline";
import { fmtEventValue, ImportanceDots } from "@/components/MarketBits";
import { Button, CheckItem, Delta, ErrorState, LoadingRows, MenuLabel, Panel, Popover, Segmented, Select, Skeleton, SourceBadge } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import {
  ASSET_CLASS_LABEL, fmtBp, fmtCompact, fmtDate, fmtDateTime, fmtInt, fmtLevel, fmtNum, fmtPct,
} from "@/lib/format";
import { useHistory, useInstrument, useInvalidatingMutation } from "@/lib/hooks";
import { KEYS, storage } from "@/lib/storage";
import type { InstrumentDetail } from "@/lib/types";
import { useAuth } from "@/features/auth/AuthProvider";
import { useCurrency } from "@/features/currency/CurrencyContext";
import { ChartWorkspace } from "@/features/drawings/ChartWorkspace";

const RANGES = ["1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX"] as const;
const PERF_PERIODS = ["1D", "1W", "1M", "3M", "YTD", "1Y", "3Y"] as const;
const SMA_PERIODS = [20, 50, 200] as const;

interface ChartOptions {
  interval: "D" | "W" | "M";
  sma: number[];
  volume: boolean;
}
const DEFAULT_CHART_OPTIONS: ChartOptions = { interval: "D", sma: [], volume: true };

export function AssetPage() {
  const { id = "" } = useParams();
  const iid = id.toUpperCase();
  const { data: d, error, isLoading, refetch } = useInstrument(iid);
  const { preferences, updatePreferences } = useAuth();
  const { currency: displayCurrency, convert, quoteConverted, quoteUnit } = useCurrency();
  const [range, setRange] = useState<string>(() => preferences?.default_timeframe || "1Y");
  const [style, setStyle] = useState<ChartType>(() => {
    if (preferences?.chart_style && ["line", "area", "candles", "bars"].includes(preferences.chart_style)) {
      return preferences.chart_style as ChartType;
    }
    const v = storage.get<string>(KEYS.chartStyle, "line");
    return (["line", "area", "candles", "bars"].includes(v) ? v : "line") as ChartType;
  });
  const [opts, setOpts] = useState<ChartOptions>(() => ({ ...DEFAULT_CHART_OPTIONS, ...storage.get<Partial<ChartOptions>>(KEYS.chartOptions, {}) }));
  const updateOpts = (patch: Partial<ChartOptions>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    storage.set(KEYS.chartOptions, next);
  };
  const hist = useHistory(iid, range, opts.interval, opts.sma);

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
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <h1 className="page-title">{d.symbol}</h1>
            <span className="text-[14px] text-ink-2">{d.name}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="num text-[30px] leading-none font-medium text-ink">
              {isYield
                ? fmtLevel(d.last, "yield")
                : quoteConverted(d)
                  ? fmtLevel(convert(d.last, d.currency), "price")
                  : fmtLevel(d.last, "price")}
            </span>
            {!isYield && (
              <span className={quoteConverted(d) ? "text-[14px] font-semibold text-accent" : "text-[12px] text-muted"}>
                {quoteUnit(d)}
              </span>
            )}
            {!isYield && quoteConverted(d) && (
              <span className="text-[12px] text-muted">
                ({fmtLevel(d.last, "price")} {d.currency} native)
              </span>
            )}
            <span className="num text-[14px]">
              {isYield ? <Delta value={d.perf["1D"]} quoteType="yield" icon /> : (
                <>
                  {d.change_1d_abs !== null && d.change_1d_abs !== undefined && (
                    <span className={`num mr-2 ${d.change_1d_abs > 0 ? "text-up" : d.change_1d_abs < 0 ? "text-down" : "text-flat"}`}>
                      {d.change_1d_abs > 0 ? "+" : d.change_1d_abs < 0 ? "−" : ""}
                      {fmtLevel(Math.abs(quoteConverted(d) ? (convert(d.change_1d_abs, d.currency) ?? d.change_1d_abs) : d.change_1d_abs))}
                    </span>
                  )}
                  <Delta value={d.perf["1D"]} icon />
                </>
              )}
            </span>
            <span className="text-[12px] text-muted">at close</span>
          </div>
          <p className="mt-2 text-[12px] text-muted">
            {[ASSET_CLASS_LABEL[d.asset_class] ?? d.asset_class, d.exchange !== "Index" ? d.exchange : null, d.sector, d.country,
              isYield
                ? "Yield, % p.a."
                : d.asset_class === "index"
                  ? `Index points (constituents in ${d.currency}); not converted`
                  : d.asset_class === "fx"
                    ? `Price of one ${d.symbol.split("/")[0]} in ${d.currency}; not converted`
                    : quoteConverted(d)
                      ? `Quoted in ${d.currency} · converted to ${displayCurrency}`
                      : `Quoted in ${d.currency}`,
              d.calendar === "daily" ? "Trades 7 days a week" : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            <AddToWatchlist instrumentId={d.id} />
            <Link to={`/compare?ids=${compareIds}&range=1Y`}>
              <Button><GitCompareArrows aria-hidden className="size-3.5" />Compare</Button>
            </Link>
          </div>
          <SourceBadge p={d.provenance} />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-x-4 gap-y-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <ChartWorkspace
            instrumentId={d.id}
            symbol={d.symbol}
            interval={opts.interval}
            tour="asset-chart"
            title={isYield ? "Yield history" : "Price history"}
            actions={
              <>
                {!isYield && (
                  <Select aria-label="Chart type" value={style}
                    onChange={(e) => {
                      const v = e.target.value as ChartType;
                      setStyle(v);
                      storage.set(KEYS.chartStyle, v);
                      updatePreferences({ chart_style: v });
                    }}>
                    <option value="line">Line</option>
                    <option value="area">Area</option>
                    {hist.data?.has_ohlc && <option value="candles">Candles</option>}
                    {hist.data?.has_ohlc && <option value="bars">OHLC bars</option>}
                  </Select>
                )}
                <Popover label="Options" width="w-60">
                  <MenuLabel>Interval</MenuLabel>
                  <div className="px-1.5 pb-1.5">
                    <Segmented label="Interval" value={opts.interval} onChange={(v) => updateOpts({ interval: v })}
                      options={[{ value: "D", label: "Daily" }, { value: "W", label: "Weekly" }, { value: "M", label: "Monthly" }]} />
                  </div>
                  <MenuLabel>Moving averages</MenuLabel>
                  {SMA_PERIODS.map((n) => (
                    <CheckItem key={n} label={`SMA ${n}`} hint={opts.interval === "D" ? `${n} days` : opts.interval === "W" ? `${n} weeks` : `${n} months`}
                      checked={opts.sma.includes(n)}
                      onChange={() => updateOpts({ sma: opts.sma.includes(n) ? opts.sma.filter((x) => x !== n) : [...opts.sma, n].sort((a, b) => a - b) })} />
                  ))}
                  {hist.data?.has_volume && (
                    <>
                      <MenuLabel>Panels</MenuLabel>
                      <CheckItem label="Volume" checked={opts.volume} onChange={() => updateOpts({ volume: !opts.volume })} />
                    </>
                  )}
                </Popover>
                <Segmented label="Range" value={range}
                  options={RANGES.filter((r) => !hist.data?.available_ranges || hist.data.available_ranges.includes(r))}
                  onChange={setRange} />
              </>
            }
            chart={hist.data && hist.data.bars.length >= 2 && !hist.error ? {
              bars: hist.data.bars, quoteType: d.quote_type, type: style,
              currency: d.asset_class === "index" ? undefined : d.currency,
              overlays: hist.data.overlays, showVolume: opts.volume,
            } : null}
            placeholder={hist.error ? <ErrorState error={hist.error} compact onRetry={() => hist.refetch()} /> :
              !hist.data ? <Skeleton className="m-3 h-[430px]" /> : (
                <p className="p-8 text-center text-[13px] text-muted">No price history available for this range.</p>
              )}
            footer={(expanded) => hist.data && (
              <div className={clsx("flex flex-wrap gap-x-5 gap-y-1 px-3 py-2 text-[12px] text-muted", expanded && "border-t border-line")}>
                <span>{range} change <Delta value={hist.data.change} quoteType={d.quote_type} className="ml-1" /></span>
                <span>High <span className="num text-ink">{fmtLevel(hist.data.high, d.quote_type)}{isYield ? "" : ` ${d.asset_class === "index" ? "pts" : d.currency}`}</span></span>
                <span>Low <span className="num text-ink">{fmtLevel(hist.data.low, d.quote_type)}{isYield ? "" : ` ${d.asset_class === "index" ? "pts" : d.currency}`}</span></span>
                <span>{hist.data.bars.length} {opts.interval === "D" ? "daily" : opts.interval === "W" ? "weekly" : "monthly"} bars</span>
                {Object.keys(hist.data.overlays ?? {}).map((k) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: OVERLAY_COLORS[k] }} />{k.replace("sma", "SMA ")}
                  </span>
                ))}
                {hist.data.truncated && <span className="text-ink">History starts after the range begins</span>}
                <span className="ml-auto">{expanded ? "Scroll to zoom · drag empty space to pan" : "Drag to pan · pinch to zoom"}</span>
              </div>
            )}
          />

          <section aria-label="Performance">
            <dl className="grid grid-cols-4 divide-x divide-line border-y border-line sm:grid-cols-7">
              {PERF_PERIODS.map((p) => (
                <div key={p} className="px-3 py-2 first:pl-0">
                  <dt className="text-[12px] text-muted">{p}</dt>
                  <dd className="mt-0.5"><Delta value={d.perf[p]} quoteType={d.quote_type} className="text-[14px]" /></dd>
                </div>
              ))}
            </dl>
          </section>

          {d.description && (
            <Section title="About">
              <p className="max-w-prose text-[13px] leading-relaxed text-ink-2">{d.description}</p>
            </Section>
          )}
        </div>
        <div className="xl:col-span-4">
          <StatsPanel d={d} />
        </div>
      </div>

      <div data-tour="asset-context" className="grid grid-cols-1 gap-x-4 gap-y-5 border-t border-line pt-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Section title="Related intelligence" actions={d.news.length > 0 ? <Link to={`/intelligence?instrument=${d.id}`} className="text-[12px] text-ink-2 hover:text-ink">All items →</Link> : undefined}>
            {d.news.length === 0 ? <p className="text-[12px] text-muted">No items mention this instrument.</p> : (
              <ul className="divide-y divide-line border-y border-line">
                {d.news.map((n) => (
                  <li key={n.id}>
                    <Link to={`/intelligence?item=${n.id}`} className="block py-2 hover:bg-panel-2">
                      <p className="text-[13px] leading-snug text-ink">{n.headline}</p>
                      <p className="mt-0.5 text-[12px] text-muted">{fmtDateTime(n.published_at)} · simulated</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Upcoming events" actions={<Link to="/calendar" className="text-[12px] text-ink-2 hover:text-ink">Full calendar →</Link>}>
            {d.events.length === 0 ? <p className="text-[12px] text-muted">No scheduled events linked to this instrument.</p> : (
              <ul className="divide-y divide-line border-y border-line">
                {d.events.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2 text-[12px]">
                    <span className="num w-[150px] shrink-0 whitespace-nowrap text-muted">{fmtDateTime(e.scheduled_at)}</span>
                    <span className="min-w-0 flex-1 truncate text-ink">{e.title}</span>
                    <ImportanceDots n={e.importance} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="space-y-5 xl:col-span-4">
          <Section title="Macro context" actions={<span className="text-[12px] text-muted">latest · change</span>}>
            {d.macro_context.length === 0 ? <p className="text-[12px] text-muted">No indicators are linked to this instrument.</p> : (
              <ul className="divide-y divide-line border-y border-line">
                {d.macro_context.map((c) => (
                  <li key={c.id}>
                    <Link to={`/calendar?indicator=${c.id}`} className="flex items-baseline gap-2 py-1.5 text-[12px] hover:bg-panel-2"
                      data-tip={c.reason === "linked" ? "Referenced by an intelligence item or event that mentions this instrument" : `Same region (${c.region}); no direct link`}>
                      <span className="min-w-0 flex-1 truncate text-ink">{c.name}</span>
                      <span className="text-[11px] text-muted">{c.reason === "linked" ? "linked" : c.region}</span>
                      <span className="num w-16 text-right text-ink">{c.latest ? fmtEventValue(c.latest.value, c.unit) : "—"}</span>
                      <span className="num w-14 text-right text-ink-2">
                        {c.change !== null && c.change !== 0 ? `${c.change > 0 ? "▲" : "▼"} ${fmtNum(Math.abs(c.change), c.unit === "k jobs" ? 0 : 2)}` : "—"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {d.macro_context.length > 0 && <p className="mt-1 text-[12px] text-muted">Indicators show context, not cause.</p>}
          </Section>
          <Section title="Related instruments" actions={<span className="text-[12px] text-muted">1M</span>}>
            <ul className="divide-y divide-line border-y border-line">
              {d.related.map((r) => (
                <li key={r.id}>
                  <Link to={`/asset/${r.id}`} className="flex items-center gap-2 py-1.5 text-[12px] hover:bg-panel-2">
                    <span className="w-14 shrink-0 font-medium text-ink">{r.symbol}</span>
                    <span className="min-w-0 flex-1 truncate text-ink-2">{r.name}</span>
                    <Sparkline values={r.spark} width={48} height={16} />
                    <Delta value={r.perf["1M"]} quoteType={r.quote_type} className="w-16 text-right" />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
          <NotesPanel d={d} />
        </div>
      </div>
    </div>
  );
}

function Section({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between pb-1.5">
        <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function row(label: string, value: React.ReactNode, tip?: string) {
  return (
    <div key={label} className="flex items-baseline justify-between gap-4 py-1 text-[12px]">
      <dt className="shrink-0 text-muted">
        <span data-tip={tip} className={tip ? "cursor-help border-b border-dotted border-muted/60" : undefined}>{label}</span>
      </dt>
      <dd className="num min-w-0 text-right text-ink">{value}</dd>
    </div>
  );
}

function StatsPanel({ d }: { d: InstrumentDetail }) {
  const { format, formatQuote } = useCurrency();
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
    row("52W high", formatQuote(n("high_52w"), d)),
    row("52W low", formatQuote(n("low_52w"), d)),
    row("From 52W high", fmtPct(n("from_52w_high"), 1)),
    row("Vol 3M", fmtPct(n("vol_3m"), 1, false), "Annualised volatility of daily log returns"),
    row("Vol 1Y", fmtPct(n("vol_1y"), 1, false)),
    row("Max DD 1Y", fmtPct(n("max_drawdown_1y"), 1), "Largest peak-to-trough decline in the last year"),
    row("Max DD (all)", fmtPct(n("max_drawdown_all"), 1),
      Array.isArray(s.max_drawdown_all_dates) ? `Peak ${fmtDate(s.max_drawdown_all_dates[0])} → trough ${fmtDate(s.max_drawdown_all_dates[1])}` : undefined),
    ...(n("beta_1y") !== null ? [row(`Beta vs ${s.beta_benchmark}`, fmtNum(n("beta_1y"), 2), "1-year daily-return beta versus the benchmark")]
      : s.beta_withheld ? [row("Beta", <span className="text-muted">withheld</span>, `Not computed: ${s.beta_withheld}. A beta between real and simulated data measures nothing real.`)] : []),
    row("1D move (z)", fmtNum(n("zscore_1d"), 1), "Last daily change in standard deviations of the prior 60 sessions"),
    ...(n("avg_volume_1m") !== null ? [row("Avg vol 1M", fmtCompact(n("avg_volume_1m")))] : []),
  ];

  let profile: React.ReactNode[] = [];
  let profileTitle = "Profile";
  switch (d.asset_class) {
    case "equity":
      profileTitle = "Valuation & fundamentals";
      profile = [
        row("Market cap", f.market_cap ? format(f.market_cap, d.currency, "price", { compact: true }) : null, "Latest price × shares outstanding"),
        row("P/E (TTM)", f.pe_ttm ? `${fmtNum(f.pe_ttm, 1)}x` : "n/m", "Latest price ÷ trailing 12-month EPS"),
        row("P/S (TTM)", f.ps_ttm ? `${fmtNum(f.ps_ttm, 1)}x` : "—"),
        row("Dividend yield", f.dividend_yield ? fmtPct(f.dividend_yield, 2, false) : "—", "Annual dividend per share ÷ latest price"),
        row("EPS (TTM)", `${fmtNum(f.eps_ttm, 2)} ${d.currency}`),
        row("Revenue (TTM)", f.revenue_ttm ? format(f.revenue_ttm, d.currency, "price", { compact: true }) : null),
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
    <div data-tour="asset-stats" className="rounded-[8px] border border-line bg-panel">
      <section className="p-3">
        <h2 className="pb-1 text-[13px] font-semibold text-ink">{profileTitle}</h2>
        {d.asset_class === "equity" && (
          <p className="pb-1 text-[12px] text-muted">
            {p.fundamentals_source
              ? `${p.fundamentals_source}${p.fundamentals_as_of ? `, quarter ending ${fmtDate(p.fundamentals_as_of as string)}` : ""}; ratios use the latest price.`
              : d.provenance.is_demo ? "Simulated company data." : "No company data from the price source yet."}
          </p>
        )}
        <dl className="divide-y divide-line/60">{profile}</dl>
        {drivers && (
          <div className="mt-2 border-t border-line pt-2">
            <p className="text-[12px] text-muted">Typical drivers</p>
            <ul className="mt-1.5 flex flex-wrap gap-1">
              {drivers.map((x) => <li key={x} className="rounded-[4px] bg-panel-2 px-1.5 py-0.5 text-[12px] text-ink-2">{x}</li>)}
            </ul>
          </div>
        )}
        {members && members.length > 0 && (
          <div className="mt-2 border-t border-line pt-2">
            <p className="text-[12px] text-muted">Members in this dataset</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {members.map((m) => <Link key={m} to={`/asset/${m}`} className="rounded-[4px] bg-panel-2 px-1.5 py-0.5 text-[12px] text-ink hover:bg-panel-3">{m}</Link>)}
            </div>
          </div>
        )}
      </section>
      <section className="border-t border-line p-3">
        <h2 className="pb-1 text-[13px] font-semibold text-ink">Risk & trading</h2>
        <dl className="divide-y divide-line/60">{risk}</dl>
        <p className="mt-2 text-[12px] text-muted">
          {d.calendar === "daily" ? "Annualised with 365 periods (7-day market)." : "Annualised with 252 trading days."} Computed from {fmtInt(n("observations"))} daily observations.
        </p>
      </section>
    </div>
  );
}

function NotesPanel({ d }: { d: InstrumentDetail }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const create = useInvalidatingMutation(
    () => api.createNote({ title: title.trim(), body, instrument_id: d.id }), [["instrument", d.id], ["notes"]]);
  return (
    <Section title="Research notes" actions={<Link to="/workspace" className="text-[12px] text-ink-2 hover:text-ink">All notes →</Link>}>
      {d.notes.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {d.notes.map((n) => (
            <li key={n.id} className="py-2">
              <p className="text-[13px] font-medium text-ink">{n.title}</p>
              <p className="mt-0.5 line-clamp-3 text-[12px] whitespace-pre-line text-ink-2">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form className="space-y-1.5 border-t border-line pt-3" onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) create.mutate(undefined, { onSuccess: () => { setTitle(""); setBody(""); } });
      }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`New note on ${d.symbol}…`} maxLength={120}
          aria-label="Note title" className="h-8 w-full rounded-[6px] border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent" />
        {title && (
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Thesis, levels to watch, open questions…"
            aria-label="Note body" className="w-full rounded-[6px] border border-line bg-bg px-2 py-1.5 text-[13px] outline-none focus:border-accent" />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={!title.trim() || create.isPending}>Save note</Button>
        </div>
      </form>
    </Section>
  );
}

function AssetSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-20 w-2/3" />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Skeleton className="h-[400px] xl:col-span-8" />
        <div className="xl:col-span-4"><LoadingRows rows={10} /></div>
      </div>
    </div>
  );
}
