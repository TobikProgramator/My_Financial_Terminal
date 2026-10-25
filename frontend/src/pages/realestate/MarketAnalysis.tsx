import clsx from "clsx";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { TimeChart } from "@/components/charts/TimeChart";
import { EmptyState, ErrorState, LoadingRows, Panel, Segmented, Skeleton, SortHeader, SourceBadge, Stat } from "@/components/ui";
import { fmtCzk, fmtDate, fmtInt, fmtMonth, fmtNum, fmtPct, fmtQuarter, SERIES_COLORS } from "@/lib/format";
import { useRealEstate, useRegion } from "@/lib/hooks";
import type { PeriodValue, RealEstateOverview, RegionMetrics, RegionRow } from "@/lib/types";
import { CategoryTag, ChartMeta } from "./shared";

type MetricKey = "flat_price_m2" | "house_price_m2" | "flat_index_change_1y" | "flat_index_change_5y" | "price_to_income";
const METRICS: { value: MetricKey; label: string; fmt: (v: number) => string; desc: string }[] = [
  { value: "flat_price_m2", label: "Flats / m²", fmt: (v) => `${fmtNum(v / 1000, 0)}k`, desc: "Average purchase price per m² of flats sold, CZK" },
  { value: "house_price_m2", label: "Houses / m²", fmt: (v) => `${fmtNum(v / 1000, 0)}k`, desc: "Average purchase price per m² of family houses sold, CZK" },
  { value: "flat_index_change_1y", label: "1Y Δ", fmt: (v) => fmtPct(v, 1), desc: "Flat price index, change over 4 quarters" },
  { value: "flat_index_change_5y", label: "5Y Δ", fmt: (v) => fmtPct(v, 0), desc: "Flat price index, change over 20 quarters" },
  { value: "price_to_income", label: "Price / income", fmt: (v) => `${fmtNum(v, 1)}y`, desc: "Years of average gross wage to buy a 70 m² flat" },
];
// Single-hue sequential ramp (dark-mode steps); higher value = brighter.
const RAMP = ["#184f95", "#256abf", "#4c8dff", "#6da7ec", "#9ec5f4"];

function rampColor(t: number): { bg: string; ink: string } {
  const i = Math.max(0, Math.min(RAMP.length - 1, Math.round(t * (RAMP.length - 1))));
  return { bg: RAMP[i], ink: i >= 3 ? "#0b1220" : "#f0f4fa" };
}

const signed = (v: number | null) => clsx("num px-2 text-right", v === null ? "text-muted" : v >= 0 ? "text-up" : "text-down");
const toPoints = (h: PeriodValue[]) => h.map((x) => ({ t: x.period, v: x.value }));
const range = (h: PeriodValue[], f: (s: string) => string) => (h.length ? `${f(h[0].period)} – ${f(h[h.length - 1].period)}` : "—");

function Change({ v, label, digits = 1 }: { v: number | null; label: string; digits?: number }) {
  if (v === null) return <span className="text-muted">{label}: —</span>;
  return <span className={v >= 0 ? "text-up" : "text-down"}>{fmtPct(v, digits)} {label}</span>;
}

/** Official statistics only: transactions (ČSÚ), price indices (ČSÚ, Eurostat), mortgage rates (CNB). */
export function MarketAnalysis() {
  const { data, error, isLoading, refetch } = useRealEstate();
  const [params, setParams] = useSearchParams();
  const [metric, setMetric] = useState<MetricKey>("flat_price_m2");
  const [sort, setSort] = useState<string>("flat_price_m2");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const regionId = params.get("region");
  const selectRegion = (id: string) => { const n = new URLSearchParams(params); n.set("region", id); setParams(n, { replace: true }); };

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
  if (data.regions.length === 0) {
    return (
      <Panel>
        <EmptyState title="No official property statistics yet"
          action={<Link to="/data" className="text-[12px] text-ink-2 underline hover:text-ink">Data &amp; sources</Link>}>
          <p className="max-w-prose text-[12px] text-muted">
            Regional prices come from the Czech Statistical Office. They appear after its first successful fetch; check Data &amp; sources if the source failed.
          </p>
        </EmptyState>
      </Panel>
    );
  }
  const n = data.national;
  const m = METRICS.find((x) => x.value === metric)!;
  const vals = data.regions.map((r) => r[metric]).filter((v): v is number => v !== null);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const latest = data.regions[0];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-3xl text-[12px] text-muted">
          Official statistics only. Prices here are what buyers actually paid (land registry), not asking prices; listings are in Property search and Rental analysis.
          Prices {latest.price_year ?? "—"} · index to {latest.flat_index_period ? fmtQuarter(latest.flat_index_period) : "—"}.
        </p>
        <SourceBadge p={data.provenance} />
      </div>

      {n && (
        <Panel title="Czech Republic" actions={<span className="flex gap-1.5"><CategoryTag cat="transactions" /><CategoryTag cat="index" /></span>}>
          <dl className="grid grid-cols-2 gap-4 p-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label={`Flats / m² · ${n.price_year ?? ""}`} value={fmtCzk(n.flat_price_m2)} sub={<Change v={n.flat_price_change_1y} label="1Y" />} />
            <Stat label={`Houses / m² · ${n.price_year ?? ""}`} value={fmtCzk(n.house_price_m2)} sub={<Change v={n.house_price_change_1y} label="1Y" />} />
            <Stat label="Flat price index" value={n.flat_index !== null ? fmtNum(n.flat_index, 1) : "—"}
              sub={<>{n.flat_index_period ? fmtQuarter(n.flat_index_period) : ""} · <Change v={n.flat_index_change_1y} label="1Y" /></>}
              tip="ČSÚ, flats, 2015 = 100, from land-registry transactions" />
            {data.hpi && (
              <Stat label="House price index" value={fmtNum(data.hpi.value, 1)}
                sub={<>{fmtQuarter(data.hpi.period)} · <Change v={data.hpi.change_1y} label="1Y" /></>}
                tip="Eurostat, all dwellings, 2015 = 100. National only, published sooner than the regional data." />
            )}
            {data.mortgage_rate ? (
              <Stat label="New mortgage rate" value={`${fmtNum(data.mortgage_rate.value, 2)}%`}
                sub={fmtMonth(data.mortgage_rate.period)} tip="CNB: average rate on new loans for house purchase" />
            ) : <Stat label="New mortgage rate" value="—" sub="not available" />}
            <Stat label={`Price / income · ${n.price_to_income_year ?? ""}`} value={n.price_to_income !== null ? `${fmtNum(n.price_to_income, 1)} years` : "—"}
              tip={`${data.assumptions.reference_flat_m2} m² flat at the average price ÷ a year of average gross wage`} />
          </dl>
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <Panel tour="re-map" className="xl:col-span-4" title="Regional map" subtitle={m.desc}>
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
                const v = r[metric];
                const shown = v === null ? "—" : m.fmt(v);
                const c = v === null ? { bg: "var(--color-panel-3)", ink: "var(--color-muted)" } : rampColor(hi === lo ? 0.5 : (v - lo) / (hi - lo));
                return (
                  <button key={cell} onClick={() => selectRegion(r.id)}
                    data-tip={`${r.name} (${r.capital_city}): ${shown}`}
                    aria-label={`${r.name}: ${shown}`}
                    aria-pressed={r.id === regionId}
                    className={clsx("flex aspect-[1.15] flex-col justify-between rounded-[4px] p-1.5 text-left transition-[outline]",
                      r.id === regionId ? "outline-2 outline-accent" : "hover:outline hover:outline-ink-2/60")}
                    style={{ background: c.bg, color: c.ink }}>
                    <span className="text-[11px] leading-tight font-semibold">{r.id}</span>
                    <span className="num text-[12px] leading-none">{shown}</span>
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
        <Panel className="xl:col-span-8" title="Regional comparison" subtitle="Click a row to open the region"
          actions={<CategoryTag cat="transactions" />}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-[12px]">
              <thead className="border-b border-line">
                <tr>
                  <SortHeader label="Region" k="name" align="left" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="Flats/m²" k="flat_price_m2" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="1Y" k="flat_price_change_1y" sort={sort} order={order} onSort={onSort} tip="Average flat price per m², change on the previous year" />
                  <SortHeader label="Houses/m²" k="house_price_m2" sort={sort} order={order} onSort={onSort} />
                  <SortHeader label="1Y" k="house_price_change_1y" sort={sort} order={order} onSort={onSort} tip="Average house price per m², change on the previous year" />
                  <SortHeader label="Index 1Y" k="flat_index_change_1y" sort={sort} order={order} onSort={onSort} tip="Flat price index, change over 4 quarters" />
                  <SortHeader label="Index 5Y" k="flat_index_change_5y" sort={sort} order={order} onSort={onSort} tip="Flat price index, change over 20 quarters" />
                  <SortHeader label="Wage" k="wage" sort={sort} order={order} onSort={onSort} tip="Average gross monthly wage, CZK" />
                  <SortHeader label="P/I" k="price_to_income" sort={sort} order={order} onSort={onSort} tip={`Years of gross wage for a ${data.assumptions.reference_flat_m2} m² flat`} />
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
                    <td className="num px-2 text-right text-ink">{fmtInt(r.flat_price_m2)}</td>
                    <td className={signed(r.flat_price_change_1y)}>{fmtPct(r.flat_price_change_1y, 1)}</td>
                    <td className="num px-2 text-right">{fmtInt(r.house_price_m2)}</td>
                    <td className={signed(r.house_price_change_1y)}>{fmtPct(r.house_price_change_1y, 1)}</td>
                    <td className={signed(r.flat_index_change_1y)}>{fmtPct(r.flat_index_change_1y, 1)}</td>
                    <td className={signed(r.flat_index_change_5y)}>{fmtPct(r.flat_index_change_5y, 0)}</td>
                    <td className="num px-2 text-right">{fmtInt(r.wage)}</td>
                    <td className="num px-2 text-right">{fmtNum(r.price_to_income, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-1.5 text-[12px] text-muted">
              CZK. Prices and wages for {latest.price_year ?? "—"}; index to {latest.flat_index_period ? fmtQuarter(latest.flat_index_period) : "—"}.
              Average prices follow the mix of properties sold each year, so they can move without like-for-like prices changing; the index is the better measure of price change.
              Price-to-income uses the wage of the same year. {data.assumptions.wage_basis}
            </p>
          </div>
        </Panel>
      </div>

      <RegionDetailPanel id={regionId ?? "PHA"} referenceM2={data.assumptions.reference_flat_m2} />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <EuropePanel data={data} />
        <MortgagePanel data={data} />
      </div>

      <Panel title="Not covered">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12px]">
            <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-medium">Metric</th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">What it would take</th>
              </tr>
            </thead>
            <tbody>
              {data.gaps.map((s) => (
                <tr key={s.metric} className="border-b border-line/60 align-top">
                  <td className="px-3 py-1.5 text-ink">{s.metric}</td>
                  <td className="px-2 py-1.5 text-ink-2">{s.real_source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function EuropePanel({ data }: { data: RealEstateOverview }) {
  const [win, setWin] = useState<"5Y" | "MAX">("5Y");
  const series = useMemo(() => data.hpi_comparison.map((c, i) => ({
    id: c.geo, label: c.name, color: c.geo === "CZ" ? "#4c8dff" : SERIES_COLORS[(i + 1) % SERIES_COLORS.length],
    points: toPoints(win === "MAX" ? c.history : c.history.slice(-21)),
  })), [data, win]);
  const fmtI = useMemo(() => (v: number) => fmtNum(v, 0), []);
  if (!data.hpi_comparison.length) {
    return <Panel title="House prices across Europe"><EmptyState title="Eurostat house price indices are not loaded yet" /></Panel>;
  }
  const cz = data.hpi_comparison.find((c) => c.geo === "CZ");
  return (
    <Panel title="House prices across Europe" subtitle="Harmonised house price index, all dwellings, 2015 = 100"
      actions={<span className="flex items-center gap-2"><CategoryTag cat="index" />
        <Segmented label="Window" size="xs" value={win} options={[{ value: "5Y", label: "5Y" }, { value: "MAX", label: "Since 2015" }]} onChange={setWin} /></span>}>
      <TimeChart series={series} format={fmtI} height={240} ariaLabel="House price indices, Czechia and neighbours" />
      <div className="overflow-x-auto border-t border-line">
        <table className="w-full text-[12px]">
          <thead className="text-[11px] tracking-wider text-muted uppercase">
            <tr><th scope="col" className="px-3 py-1 text-left font-medium">Area</th><th scope="col" className="px-2 py-1 text-right font-medium">Index</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">1Y</th><th scope="col" className="px-2 py-1 text-right font-medium">5Y</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">Latest</th></tr>
          </thead>
          <tbody>
            {data.hpi_comparison.map((c) => (
              <tr key={c.geo} className={clsx("border-t border-line/60", c.geo === "CZ" && "text-ink")}>
                <td className="px-3 py-1">{c.name}</td>
                <td className="num px-2 text-right">{fmtNum(c.value, 1)}</td>
                <td className={signed(c.change_1y)}>{fmtPct(c.change_1y, 1)}</td>
                <td className={signed(c.change_5y)}>{fmtPct(c.change_5y, 0)}</td>
                <td className="num px-2 text-right text-muted">{fmtQuarter(c.period)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ChartMeta items={[
        ["Definition", "Price change of all dwellings bought by households (new and existing), quality-adjusted; levels are not comparable across countries, only the change since 2015."],
        ["Units", "Index, 2015 = 100, quarterly"], ["Scope", "National; EU = 27 member states"],
        ["Source", <>Eurostat prc_hpi_q {cz?.provenance && <SourceBadge p={cz.provenance} className="ml-1" />}</>],
        ["Range", cz ? range(cz.history, fmtQuarter) : "—"],
      ]} />
    </Panel>
  );
}

function MortgagePanel({ data }: { data: RealEstateOverview }) {
  const mr = data.mortgage_rate;
  const series = useMemo(() => mr ? [{ id: "mortgage", label: "New mortgage rate", color: "#4c8dff", points: toPoints(mr.history) }] : [], [mr]);
  const fmtP = useMemo(() => (v: number) => `${fmtNum(v, 2)}%`, []);
  if (!mr) {
    return (
      <Panel title="Mortgage rates">
        <EmptyState title="Mortgage-rate statistics are not loaded yet">The CNB series arrives with the ECB source; check Data &amp; sources.</EmptyState>
      </Panel>
    );
  }
  const yearAgo = mr.history.length > 12 ? mr.history[mr.history.length - 13] : null;
  return (
    <Panel title="Mortgage rates" subtitle="Average rate on new loans for house purchase, Czechia"
      actions={<CategoryTag cat="official_rate" />}>
      <dl className="grid grid-cols-3 gap-4 border-b border-line p-3">
        <Stat label={`Latest · ${fmtMonth(mr.period)}`} value={`${fmtNum(mr.value, 2)}%`} />
        <Stat label="A year earlier" value={yearAgo ? `${fmtNum(yearAgo.value, 2)}%` : "—"} sub={yearAgo ? fmtMonth(yearAgo.period) : undefined} />
        <Stat label="Change" value={yearAgo ? `${mr.value - yearAgo.value >= 0 ? "+" : "−"}${fmtNum(Math.abs(mr.value - yearAgo.value), 2)} pp` : "—"} />
      </dl>
      <TimeChart series={series} format={fmtP} height={196} legend={false} ariaLabel="Czech new mortgage rate history" />
      <ChartMeta items={[
        ["Definition", mr.description ?? mr.name],
        ["Units", "% a year, monthly"], ["Scope", "Czechia, banks, new business in CZK"],
        ["Source", <>Czech National Bank MFI statistics via the ECB Data Portal <SourceBadge p={mr.provenance} className="ml-1" /></>],
        ["Range", range(mr.history, fmtMonth)],
      ]} />
      <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">Lending volumes and the rate on pure new loans (ČNB ARAD): <Link to="/real-estate?view=finance" className="text-accent">Housing finance →</Link></p>
    </Panel>
  );
}

function RegionDetailPanel({ id, referenceM2 }: { id: string; referenceM2: number }) {
  const { data, error, isLoading } = useRegion(id);
  const priceSeries = useMemo(() => !data ? [] : [
    { id: "flats", label: "Flats", color: "#4c8dff", points: toPoints(data.flat_price_history) },
    { id: "houses", label: "Family houses", color: "#8b98a9", points: toPoints(data.house_price_history) },
  ], [data]);
  const indexSeries = useMemo(() => !data ? [] : [
    { id: "region", label: data.name, color: "#4c8dff", points: toPoints(data.index_history) },
    { id: "cz", label: "Czechia", color: "#8b98a9", points: toPoints(data.national_index_history) },
  ], [data]);
  const ptiSeries = useMemo(() => !data ? [] : [
    { id: "pti", label: "Price / income", color: "#35c98b", points: toPoints(data.price_to_income_history) },
  ], [data]);
  const fmtK = useMemo(() => (v: number) => fmtInt(v), []);
  const fmtI = useMemo(() => (v: number) => fmtNum(v, 0), []);
  const fmtY = useMemo(() => (v: number) => `${fmtNum(v, 1)}y`, []);

  if (error) return <ErrorState error={error} compact />;
  if (isLoading || !data) return <Skeleton className="h-80 w-full" />;
  const l: RegionMetrics = data.latest;
  const flatPrice = l.flat_price_m2 !== null ? l.flat_price_m2 * referenceM2 : null;
  const year = (s: string) => s.slice(0, 4);
  return (
    <div data-tour="re-detail">
      <Panel title={`${data.name} · ${data.name_local}`} subtitle={`${data.capital_city} · ${data.nuts_code ?? ""}`}
        actions={<SourceBadge p={data.provenance} />}>
        <dl className="grid grid-cols-2 gap-4 border-b border-line p-3 sm:grid-cols-4 lg:grid-cols-7">
          <Stat label={`Flats / m² · ${l.price_year ?? ""}`} value={fmtCzk(l.flat_price_m2)} sub={<Change v={l.flat_price_change_1y} label="1Y" />} />
          <Stat label={`Houses / m² · ${l.price_year ?? ""}`} value={fmtCzk(l.house_price_m2)} sub={<Change v={l.house_price_change_1y} label="1Y" />} />
          <Stat label="Flat price index" value={l.flat_index !== null ? fmtNum(l.flat_index, 1) : "—"}
            sub={l.flat_index_period ? fmtQuarter(l.flat_index_period) : undefined} tip="2015 = 100" />
          <Stat label="Index change" value={<Change v={l.flat_index_change_1y} label="1Y" />} sub={<Change v={l.flat_index_change_5y} label="5Y" digits={0} />} />
          <Stat label={`${referenceM2} m² flat`} value={fmtCzk(flatPrice)} tip="At the average price per m²" />
          <Stat label={`Avg gross wage · ${l.wage_year ?? ""}`} value={fmtCzk(l.wage)} sub="per month" />
          <Stat label="Price / income" value={l.price_to_income !== null ? `${fmtNum(l.price_to_income, 1)} years` : "—"}
            sub={l.price_to_income_year ? String(l.price_to_income_year) : undefined} />
        </dl>
        <div className="grid grid-cols-1 gap-px bg-line lg:grid-cols-3">
          <div className="bg-panel">
            <p className="flex items-center justify-between px-3 pt-2 text-[11px] font-medium text-ink-2">Average purchase price per m² <CategoryTag cat="transactions" /></p>
            <TimeChart series={priceSeries} format={fmtK} height={200} ariaLabel="Average price per square metre, flats and houses" />
            <ChartMeta items={[["Definition", "Average price paid per m² of floor area in completed purchases"], ["Units", "CZK per m², annual"],
              ["Scope", data.name], ["Source", "ČSÚ from land-registry (ČÚZK) data"], ["Range", range(data.flat_price_history, year)]]} />
          </div>
          <div className="bg-panel">
            <p className="flex items-center justify-between px-3 pt-2 text-[11px] font-medium text-ink-2">Flat price index <CategoryTag cat="index" /></p>
            <TimeChart series={indexSeries} format={fmtI} height={200} ariaLabel="Flat price index versus Czechia" />
            <ChartMeta items={[["Definition", "Price change of flats in completed purchases"], ["Units", "Index, 2015 = 100, quarterly"],
              ["Scope", `${data.name} and Czechia`], ["Source", "ČSÚ from land-registry (ČÚZK) data"], ["Range", range(data.index_history, fmtQuarter)]]} />
          </div>
          <div className="bg-panel">
            <p className="flex items-center justify-between px-3 pt-2 text-[11px] font-medium text-ink-2">Price / income <CategoryTag cat="calculated" /></p>
            <TimeChart series={ptiSeries} format={fmtY} height={200} legend={false} ariaLabel="Price to income history" />
            <ChartMeta items={[["Definition", `${referenceM2} m² flat at the year's average price ÷ 12 × average gross monthly wage of the same year`],
              ["Units", "Years of wage"], ["Scope", data.name],
              ["Source", "Calculated from ČSÚ prices and wages"],
              ["Range", `${data.price_to_income_history.map((h) => year(h.period)).join(", ") || "—"} (years with a regional wage figure)`]]} />
          </div>
        </div>
        <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">
          Related: <Link to="/calendar?indicator=CZ_CPI" className="text-accent">Czech CPI</Link> · <Link to="/calendar?indicator=CNB_REPO" className="text-accent">CNB repo rate</Link>
          {data.provenance?.retrieved_at && <> · retrieved {fmtDate(data.provenance.retrieved_at)}</>}
        </p>
      </Panel>
    </div>
  );
}
