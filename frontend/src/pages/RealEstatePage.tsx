import clsx from "clsx";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { TimeChart } from "@/components/charts/TimeChart";
import { DemoTag, ErrorState, LoadingRows, Panel, Segmented, Skeleton, SortHeader, Stat } from "@/components/ui";
import { fmtCzk, fmtInt, fmtNum, fmtPct, fmtQuarter } from "@/lib/format";
import { useRealEstate, useRegion } from "@/lib/hooks";
import { useCurrency } from "@/features/currency/CurrencyContext";
import type { RegionRow } from "@/lib/types";

type MetricKey = "price_per_m2" | "gross_yield" | "price_change_1y" | "price_to_income" | "mortgage_payment_share";
const METRICS: { value: MetricKey; label: string; fmt: (v: number) => string; desc: string }[] = [
  { value: "price_per_m2", label: "Price / m²", fmt: (v) => `${fmtNum(v / 1000, 0)}k`, desc: "Asking price per m², existing flats, CZK" },
  { value: "gross_yield", label: "Gross yield", fmt: (v) => fmtPct(v, 1, false), desc: "Annual rent ÷ price, before costs and vacancy" },
  { value: "price_change_1y", label: "1Y price Δ", fmt: (v) => fmtPct(v, 1), desc: "Change in asking price per m² over 4 quarters" },
  { value: "price_to_income", label: "Price / income", fmt: (v) => `${fmtNum(v, 1)}y`, desc: "Years of average gross wage to buy a 70 m² flat" },
  { value: "mortgage_payment_share", label: "Payment / wage", fmt: (v) => fmtPct(v, 0, false), desc: "Monthly mortgage payment as share of avg gross wage" },
];
// Single-hue sequential ramp (dark-mode steps); higher value = brighter.
const RAMP = ["#184f95", "#256abf", "#4c8dff", "#6da7ec", "#9ec5f4"];

function rampColor(t: number): { bg: string; ink: string } {
  const i = Math.max(0, Math.min(RAMP.length - 1, Math.round(t * (RAMP.length - 1))));
  return { bg: RAMP[i], ink: i >= 3 ? "#0b1220" : "#f0f4fa" };
}

export function RealEstatePage() {
  const { data, error, isLoading, refetch } = useRealEstate();
  const [params, setParams] = useSearchParams();
  const [metric, setMetric] = useState<MetricKey>("price_per_m2");
  const [sort, setSort] = useState<string>("price_per_m2");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const regionId = params.get("region");
  const selectRegion = (id: string) => setParams({ region: id }, { replace: true });

  const rows = useMemo(() => {
    const r = [...(data?.regions ?? [])];
    r.sort((a, b) => {
      const av = (a as unknown as Record<string, number | string | null>)[sort];
      const bv = (b as unknown as Record<string, number | string | null>)[sort];
      const cmp = typeof av === "string" ? String(av).localeCompare(String(bv)) : ((av as number) ?? -Infinity) - ((bv as number) ?? -Infinity);
      return order === "asc" ? cmp : -cmp;
    });
    return r;
  }, [data, sort, order]);
  const onSort = (k: string) => {
    if (k === sort) setOrder(order === "asc" ? "desc" : "asc");
    else { setSort(k); setOrder(k === "name" ? "asc" : "desc"); }
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !data) return <LoadingRows rows={14} />;
  const n = data.national;
  const mr = data.mortgage_rate;
  const m = METRICS.find((x) => x.value === metric)!;
  const vals = data.regions.map((r) => r[metric] as number).filter((v) => v !== null && v !== undefined);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">Czech residential real estate</h1>
        <p className="text-[12px] text-muted">
          Prices, rents, yields and affordability across the 14 regions (kraje), quarterly since 2016 · latest {data.as_of_period ? fmtQuarter(data.as_of_period) : "—"}
        </p>
      </div>
      <div className="flex items-start gap-2.5 border border-demo/30 bg-demo/5 px-3 py-2 text-[12px] text-ink-2">
        <DemoTag className="mt-0.5 shrink-0" label="Illustrative" />
        <p>
          Values are <strong className="text-ink">illustrative estimates</strong> chosen to reflect the broad regional pattern of the market; they are not
          ČSÚ, CNB or listing-portal statistics. The panel at the bottom lists which datasets would make each metric real.
        </p>
      </div>

      {n && (
        <Panel title="Czech Republic · population-weighted">
          <dl className="grid grid-cols-2 gap-4 p-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Price / m²" value={fmtCzk(n.price_per_m2)} />
            <Stat label="Rent / m² / month" value={fmtCzk(n.rent_per_m2)} />
            <Stat label="Gross yield" value={fmtPct(n.gross_yield, 2, false)} />
            <Stat label="New mortgage rate" value={mr ? `${fmtNum(mr.value, 2)}%` : "—"} sub={mr ? `CZ_MORTGAGE · ${mr.period.slice(0, 7)}` : undefined} />
            <Stat label="Yield − mortgage" value={mr ? <span className={n.gross_yield * 100 - mr.value < 0 ? "text-down" : "text-up"}>{fmtNum(n.gross_yield * 100 - mr.value, 2)} pp</span> : "—"}
              tip="Negative: gross rent alone does not cover mortgage interest for a fully leveraged buyer" />
            <Stat label="Price / income" value={`${fmtNum(n.price_to_income, 1)} years`} tip="70 m² flat ÷ annual average gross wage" />
          </dl>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel tour="re-map" className="xl:col-span-4" title="Regional map"
          subtitle={m.desc}>
          <div className="overflow-x-auto border-b border-line px-3 py-2">
            <Segmented label="Map metric" size="xs" value={metric} options={METRICS.map((x) => ({ value: x.value, label: x.label }))} onChange={setMetric} />
          </div>
          <div className="p-3">
            <div className="grid grid-cols-6 gap-1" role="group" aria-label={`Regions by ${m.label}`}>
              {Array.from({ length: 3 * 6 }, (_, cell) => {
                const x = cell % 6;
                const y = Math.floor(cell / 6);
                const r = data.regions.find((rr) => rr.map_x === x && rr.map_y === y);
                if (!r) return <div key={cell} aria-hidden />;
                const v = r[metric] as number;
                const t = hi === lo ? 0.5 : (v - lo) / (hi - lo);
                const c = rampColor(t);
                return (
                  <button key={cell} onClick={() => selectRegion(r.id)}
                    data-tip={`${r.name} (${r.capital_city}): ${m.fmt(v)}`}
                    aria-label={`${r.name}: ${m.fmt(v)}`}
                    aria-pressed={r.id === regionId}
                    className={clsx("flex aspect-[1.15] flex-col justify-between rounded-[4px] p-1.5 text-left transition-[outline]",
                      r.id === regionId ? "outline-2 outline-accent" : "hover:outline hover:outline-ink-2/60")}
                    style={{ background: c.bg, color: c.ink }}>
                    <span className="text-[11px] leading-tight font-semibold">{r.id}</span>
                    <span className="num text-[12px] leading-none">{m.fmt(v)}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-muted">
              <span className="num">{m.fmt(lo)}</span>
              <span aria-hidden className="flex h-2 flex-1 overflow-hidden rounded-sm">
                {RAMP.map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}
              </span>
              <span className="num">{m.fmt(hi)}</span>
            </div>
            <p className="mt-2 text-[11px] text-muted">Schematic tile map: each tile is one region placed roughly by geography (PHA = Prague, JMK = South Moravia/Brno, MSK = Moravia-Silesia/Ostrava).</p>
          </div>
        </Panel>
        <Panel className="xl:col-span-8" title="Regional comparison" subtitle="Click a row to open the region">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[12px]">
              <thead className="border-b border-line">
                <tr>
                  <SortHeader label="Region" k="name" align="left" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="Price/m²" k="price_per_m2" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="1Y" k="price_change_1y" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="5Y" k="price_change_5y" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="Rent/m²" k="rent_per_m2" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="Yield" k="gross_yield" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="vs mortg." k="yield_spread" sort={sort} order={order} onSort={onSort} tip="Gross yield minus average new-mortgage rate" />
                  <SortHeader label="P/I" k="price_to_income" sort={sort} order={order} onSort={onSort} tip="Years of gross wage for a 70 m² flat" />
                  <SortHeader label="Pay/wage" k="mortgage_payment_share" sort={sort} order={order} onSort={onSort} />
                </tr>
              </thead>
              <tbody>
                {rows.map((r: RegionRow) => (
                  <tr key={r.id} onClick={() => selectRegion(r.id)}
                    className={clsx("cursor-pointer border-b border-line/60", r.id === regionId ? "bg-panel-3" : "hover:bg-panel-2")}>
                    <td className="px-2 py-1.5 pl-3">
                      <span className="font-medium text-ink">{r.name}</span>
                      <span className="ml-1.5 text-[11px] text-muted">{r.capital_city}</span>
                    </td>
                    <td className="num px-2 text-right">{fmtInt(r.price_per_m2)}</td>
                    <td className={clsx("num px-2 text-right", (r.price_change_1y ?? 0) >= 0 ? "text-up" : "text-down")}>{fmtPct(r.price_change_1y, 1)}</td>
                    <td className={clsx("num px-2 text-right", (r.price_change_5y ?? 0) >= 0 ? "text-up" : "text-down")}>{fmtPct(r.price_change_5y, 0)}</td>
                    <td className="num px-2 text-right">{fmtInt(r.rent_per_m2)}</td>
                    <td className="num px-2 text-right text-ink">{fmtPct(r.gross_yield, 2, false)}</td>
                    <td className={clsx("num px-2 text-right", (r.yield_spread ?? 0) < 0 ? "text-down" : "text-up")}>
                      {r.yield_spread !== undefined ? `${r.yield_spread >= 0 ? "+" : "−"}${fmtNum(Math.abs(r.yield_spread * 100), 2)} pp` : "—"}
                    </td>
                    <td className="num px-2 text-right">{fmtNum(r.price_to_income, 1)}</td>
                    <td className="num px-2 text-right">{fmtPct(r.mortgage_payment_share, 0, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-1.5 text-[12px] text-muted">
              CZK. Affordability assumes a {data.assumptions.reference_flat_m2} m² flat, {data.assumptions.ltv * 100}% LTV, {data.assumptions.term_years}-year annuity at the latest average new-mortgage rate. {data.assumptions.wage_basis}
            </p>
          </div>
        </Panel>
      </div>

      <RegionDetailPanel id={regionId ?? "PHA"} />

      <Panel title="What it takes to make these metrics real">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12px]">
            <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Metric</th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">Status in this build</th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">Dataset(s) needed</th>
              </tr>
            </thead>
            <tbody>
              {data.metric_status.map((s) => (
                <tr key={s.metric} className="border-b border-line/60 align-top">
                  <td className="px-3 py-1.5 text-ink">{s.metric}</td>
                  <td className="px-2 py-1.5"><span className="rounded-[4px] border border-demo/40 px-1.5 text-[11px] text-demo">{s.status}</span></td>
                  <td className="px-2 py-1.5 text-ink-2">{s.real_source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-1.5 text-[12px] text-muted">Listing-portal data is typically licensed and may not be redistributed; official statistics have publication lags. See docs/DATA_SOURCES.md.</p>
        </div>
      </Panel>
    </div>
  );
}

function RegionDetailPanel({ id }: { id: string }) {
  const { data, error, isLoading } = useRegion(id);
  const priceSeries = useMemo(() => !data ? [] : [{
    id: "price", label: "Price / m²", color: "#4c8dff", points: data.history.map((h) => ({ t: h.period, v: h.price_per_m2 })),
  }], [data]);
  const rentSeries = useMemo(() => !data ? [] : [{
    id: "rent", label: "Rent / m² / month", color: "#199e70", points: data.history.map((h) => ({ t: h.period, v: h.rent_per_m2 })),
  }], [data]);
  const yieldSeries = useMemo(() => !data ? [] : [
    { id: "yield", label: "Gross rental yield", color: "#c98500", points: data.history.map((h) => ({ t: h.period, v: h.gross_yield * 100 })) },
    { id: "mortgage", label: "Avg new mortgage rate", color: "#d55181", points: data.history.map((h) => ({ t: h.period, v: h.mortgage_rate })) },
  ], [data]);
  const fmtK = useMemo(() => (v: number) => fmtInt(v), []);
  const fmtP = useMemo(() => (v: number) => `${fmtNum(v, 2)}%`, []);

  if (error) return <ErrorState error={error} compact />;
  if (isLoading || !data) return <Skeleton className="h-80 w-full" />;
  const l = data.latest!;
  return (
    <div data-tour="re-detail">
      <Panel title={`${data.name} · ${data.name_local}`} subtitle={`${data.capital_city} · ${data.nuts_code} · population ${fmtInt(data.population)}`}
        actions={<DemoTag label="Illustrative" />}>
        <dl className="grid grid-cols-2 gap-4 border-b border-line p-3 sm:grid-cols-4 lg:grid-cols-8">
          <Stat label="Price / m²" value={fmtCzk(l.price_per_m2)} sub={<span className={(data.price_change_1y ?? 0) >= 0 ? "text-up" : "text-down"}>{fmtPct(data.price_change_1y, 1)} 1Y</span>} />
          <Stat label="Rent / m²" value={fmtCzk(l.rent_per_m2)} sub={`${fmtPct(data.rent_change_1y, 1)} 1Y`} />
          <Stat label="Gross yield" value={fmtPct(l.gross_yield, 2, false)} />
          <Stat label="Mortgage rate" value={l.mortgage_rate !== null ? `${fmtNum(l.mortgage_rate, 2)}%` : "—"} />
          <Stat label="70 m² flat" value={fmtCzk(l.flat_price)} />
          <Stat label="Monthly payment" value={l.mortgage_payment ? fmtCzk(l.mortgage_payment) : "—"} tip="80% LTV, 30-year annuity" />
          <Stat label="Payment / wage" value={fmtPct(l.mortgage_payment_share, 0, false)} sub={`avg gross wage ${fmtCzk(l.avg_gross_wage)}`} />
          <Stat label="5Y price change" value={fmtPct(data.price_change_5y, 0)} />
        </dl>
        <div className="grid grid-cols-1 gap-px bg-line lg:grid-cols-3">
          <div className="bg-panel"><p className="px-3 pt-2 text-[11px] font-medium text-ink-2">Asking price per m² (CZK)</p>
            <TimeChart series={priceSeries} format={fmtK} height={200} legend={false} ariaLabel="Price per square metre history" /></div>
          <div className="bg-panel"><p className="px-3 pt-2 text-[11px] font-medium text-ink-2">Rent per m² per month (CZK)</p>
            <TimeChart series={rentSeries} format={fmtK} height={200} legend={false} ariaLabel="Rent per square metre history" /></div>
          <div className="bg-panel"><p className="px-3 pt-2 text-[11px] font-medium text-ink-2">Gross yield vs. mortgage rate (% p.a.)</p>
            <TimeChart series={yieldSeries} format={fmtP} height={176} ariaLabel="Gross yield versus mortgage rate" /></div>
        </div>
        <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">
          Mortgage-rate series before Oct 2021 is not in the dataset, so the comparison starts there. Related: <Link to="/calendar?indicator=CZ_MORTGAGE" className="text-accent">CZ mortgage rate</Link> · <Link to="/calendar?indicator=CNB_REPO" className="text-accent">CNB repo rate</Link>
        </p>
      </Panel>
    </div>
  );
}
