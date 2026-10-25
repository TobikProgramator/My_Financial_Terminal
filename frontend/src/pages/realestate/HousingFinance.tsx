import clsx from "clsx";
import { ExternalLink } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TimeChart } from "@/components/charts/TimeChart";
import { EmptyState, ErrorState, LoadingRows, Panel, Segmented, SourceBadge, Stat } from "@/components/ui";
import { fmtDate, fmtDateTime, fmtInt, fmtMonth, fmtNum, fmtPct, fmtQuarter } from "@/lib/format";
import { useHousingFinance } from "@/lib/hooks";
import type { HFPoint, HFSeries, HousingFinance as HF, PeriodValue } from "@/lib/types";
import { CategoryTag, ChartMeta } from "./shared";

const RANGES = [{ value: "1Y", months: 12 }, { value: "3Y", months: 36 }, { value: "5Y", months: 60 }, { value: "MAX", months: Infinity }] as const;
type Range = (typeof RANGES)[number]["value"];
const BUSINESS: Record<string, string> = {
  all: "All new business", pure_new: "Pure new loans", refinancing: "Refinancing", other_new: "Other new agreements",
};
type Measure = "monthly" | "avg3m" | "sum12m";
const RATE_COLORS = ["#4c8dff", "#35c98b"];
const PART_COLORS: Record<string, string> = { pure_new: "#4c8dff", refinancing: "#d95926", other_new: "#8b98a9" };
const CMP_COLORS: Record<string, string> = { lending: "#4c8dff", flat_index: "#35c98b", hpi: "#c98500" };

const ARAD_LINK = (url: string) => (
  <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent">ČNB ARAD <ExternalLink className="size-3" /></a>
);

/** Keep the last `months` of a monthly series (by observation period, not retrieval date). */
function clip<T extends { period: string }>(points: T[], months: number): T[] {
  if (!points.length || !Number.isFinite(months)) return points;
  const last = points[points.length - 1].period;
  const [y, m] = last.split("-").map(Number);
  const k = y * 12 + (m - 1) - (months - 1);
  const from = `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}-01`;
  return points.filter((p) => p.period >= from);
}

const pts = (h: (PeriodValue | HFPoint)[]) => h.map((p) => ({ t: p.period, v: p.value }));
const rangeText = (h: { period: string }[], f: (s: string) => string = fmtMonth) => (h.length ? `${f(h[0].period)} – ${f(h[h.length - 1].period)}` : "—");

function signedPct(v: number | null | undefined, digits = 1) {
  if (v === null || v === undefined) return <span className="text-muted">—</span>;
  return <span className={v >= 0 ? "text-up" : "text-down"}>{fmtPct(v, digits)}</span>;
}

export function HousingFinance() {
  const { data, error, isLoading, refetch } = useHousingFinance();
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !data) return <LoadingRows rows={10} />;
  if (!data.available) return <NotConnected data={data} />;
  return <Connected data={data} />;
}

function SourceLine({ data }: { data: HF }) {
  const updated = data.series.map((s) => s.update_date).filter(Boolean).sort().pop();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[6px] border border-line bg-panel px-3 py-2 text-[12px]">
      <span className="font-medium text-ink">{data.source.citation}</span>
      <span className="text-muted">Database {ARAD_LINK(data.source.url)}</span>
      <span className="text-muted">ARAD last updated <span className="num text-ink-2">{updated ? fmtDateTime(updated) : "—"}</span></span>
      <span className="text-muted">Retrieved here <span className="num text-ink-2">{data.source.retrieved_at ? fmtDateTime(data.source.retrieved_at) : "—"}</span></span>
      <span className="text-muted">Showing stored observations; ARAD is checked at each scheduled refresh.</span>
      {data.source.last_error && <span role="status" className="w-full text-ink-2">Last refresh failed, showing the previous retrieval: {data.source.last_error}</span>}
    </div>
  );
}

function NotConnected({ data }: { data: HF }) {
  const f = data.fallback_rate;
  const series = useMemo(() => f ? [{ id: "rate", label: f.name, color: "#4c8dff", points: pts(f.history) }] : [], [f]);
  const fmtP = useMemo(() => (v: number) => `${fmtNum(v, 2)}%`, []);
  return (
    <div className="space-y-3">
      <Panel title="Housing finance" subtitle="New loans for house purchase, from the Czech National Bank's ARAD database">
        <EmptyState title={data.configured ? "No ARAD data retrieved yet" : "ČNB ARAD is not connected"}>
          {data.configured ? (
            <>The key is set; data appears after the next refresh (Data &amp; sources → Refresh now).{data.source.last_error && <> Last attempt: {data.source.last_error}</>}</>
          ) : (
            <>Create a free API key in your ARAD account (user menu → API Key Management), add it to <code>backend/.env</code> as
              CNB_ARAD_API_KEY and restart the API. The key stays on the server.</>
          )}
        </EmptyState>
      </Panel>
      {f && (
        <Panel title="Interest rate on new housing loans" subtitle="Available without ARAD" actions={<CategoryTag cat="official_rate" />}>
          <dl className="grid grid-cols-2 gap-4 border-b border-line p-3">
            <Stat label={`Latest · ${fmtMonth(f.latest.period)}`} value={`${fmtNum(f.latest.value, 2)}%`} />
          </dl>
          <TimeChart series={series} format={fmtP} height={200} legend={false} ariaLabel="New mortgage rate history" />
          <ChartMeta items={[["Definition", f.description ?? f.name], ["Units", "% a year, monthly"],
            ["Source", <>ČNB statistic via the ECB Data Portal <SourceBadge p={f.provenance} className="ml-1" /></>],
            ["Note", f.note], ["Range", rangeText(f.history)]]} />
        </Panel>
      )}
      <Unavailable data={data} />
    </div>
  );
}

function Connected({ data }: { data: HF }) {
  const vols = data.series.filter((s) => s.kind === "volume" && s.history.length);
  const rates = data.series.filter((s) => s.kind === "rate" && s.history.length);
  const [business, setBusiness] = useState<string>(vols.find((v) => v.business === "pure_new") ? "pure_new" : vols[0]?.business ?? "all");
  const [measure, setMeasure] = useState<Measure>("monthly");
  const sel = vols.find((v) => v.business === business) ?? vols[0];
  const span = sel ? sel.history.length : rates[0]?.history.length ?? 0;
  const ranges = RANGES.filter((r) => r.months === Infinity || r.months <= span);
  const [range, setRange] = useState<Range>(ranges.some((r) => r.value === "5Y") ? "5Y" : "MAX");
  const months = RANGES.find((r) => r.value === range)!.months;

  return (
    <div className="space-y-3">
      <SourceLine data={data} />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label="Date range" value={range} options={ranges.map((r) => ({ value: r.value, label: r.value }))} onChange={setRange} />
        <span className="text-[11px] text-muted">Ranges are offered only where ARAD has that much history ({span} months).</span>
      </div>
      {sel && <LendingPanel s={sel} vols={vols} business={business} setBusiness={setBusiness} measure={measure} setMeasure={setMeasure} months={months} citation={data.source.citation} />}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {sel && <ChangePanel s={sel} months={months} />}
        {rates.length > 0 && <RatePanel rates={rates} months={months} />}
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <CompositionPanel data={data} vols={vols} months={months} />
        <ComparisonPanel data={data} />
      </div>
      <SeriesTable data={data} />
      <Unavailable data={data} />
    </div>
  );
}

function LendingPanel({ s, vols, business, setBusiness, measure, setMeasure, months, citation }: {
  s: HFSeries; vols: HFSeries[]; business: string; setBusiness: (b: string) => void; measure: Measure; setMeasure: (m: Measure) => void;
  months: number; citation: string;
}) {
  const L = s.derived.latest;
  const source = measure === "monthly" ? s.history : measure === "avg3m" ? s.derived.avg3m ?? [] : s.derived.sum12m ?? [];
  const shown = clip(source as { period: string; value: number | null }[], months);
  const series = useMemo(() => [{ id: s.id, label: `${BUSINESS[s.business]}${measure === "avg3m" ? ", 3-month average" : measure === "sum12m" ? ", 12-month total" : ""}`,
    color: "#4c8dff", points: pts(shown) }], [s, measure, shown]);
  const fmtV = useMemo(() => (v: number) => fmtInt(v), []);
  const unit = s.unit ?? s.unit_published ?? "";
  return (
    <Panel title="New lending for house purchase" subtitle={`${s.official_name ?? s.name} · ${unit}, monthly`}
      actions={<span className="flex flex-wrap items-center gap-1.5"><CategoryTag cat="official_lending" />
        <Segmented label="Loan category" size="xs" value={business} options={vols.map((v) => ({ value: v.business, label: BUSINESS[v.business] }))} onChange={setBusiness} /></span>}>
      <dl className="grid grid-cols-2 gap-4 border-b border-line p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={`Volume · ${s.latest ? fmtMonth(s.latest.period) : ""}`} value={s.latest ? `${fmtInt(s.latest.value)}` : "—"} sub={unit} />
        <Stat label="Month on month" value={signedPct(L.mom)} tip="Against the previous month; not shown across a missing month" />
        <Stat label="Year on year" value={signedPct(L.yoy)} tip="Against the same month a year earlier" />
        <Stat label="3-month average" value={L.avg3m != null ? fmtInt(L.avg3m) : "—"} sub={unit} tip="Calculated here from the last three published months" />
        <Stat label="12-month total" value={L.sum12m != null ? fmtInt(L.sum12m) : "—"} sub={unit} tip="Calculated here: the last twelve published months" />
        <Stat label="12-month total, YoY" value={signedPct(L.sum12m_yoy)} tip="The longer-term trend: last 12 months against the 12 before" />
      </dl>
      <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
        <Segmented label="Measure" size="xs" value={measure} onChange={setMeasure}
          options={[{ value: "monthly", label: "Monthly" }, { value: "avg3m", label: "3-month average" }, { value: "sum12m", label: "12-month total" }]} />
        <span className="text-[11px] text-muted">Absolute volumes; percentage changes are in the chart below.</span>
      </div>
      <TimeChart series={series} format={fmtV} height={260} ariaLabel="New housing loan volumes" />
      <ChartMeta items={[
        ["Definition", s.definition],
        ["Units", `${unit}${measure === "monthly" ? ", per month as published" : measure === "avg3m" ? ", average of 3 consecutive months (calculated)" : ", sum of 12 consecutive months (calculated)"}`],
        ["Scope", "Czechia; banks including building societies"],
        ["Source", <>{citation}, series {s.arad_id}{measure !== "monthly" && "; transformed here"}</>],
        ["Range", rangeText(shown.filter((p) => p.value !== null))],
      ]} />
    </Panel>
  );
}

function ChangePanel({ s, months }: { s: HFSeries; months: number }) {
  const [which, setWhich] = useState<"yoy" | "mom">("yoy");
  const pointsSrc = clip((which === "yoy" ? s.derived.yoy : s.derived.mom) ?? [], months);
  const series = useMemo(() => [{ id: which, label: which === "yoy" ? "Year on year" : "Month on month", color: "#8b98a9",
    points: pointsSrc.map((p) => ({ t: p.period, v: p.value === null ? null : p.value * 100 })) }], [which, pointsSrc]);
  const fmtP = useMemo(() => (v: number) => `${fmtNum(v, 1)}%`, []);
  return (
    <Panel title="Change in new lending" subtitle={`${BUSINESS[s.business]} · percentage change, calculated`}
      actions={<span className="flex items-center gap-1.5"><CategoryTag cat="calculated" />
        <Segmented label="Change" size="xs" value={which} onChange={setWhich} options={[{ value: "yoy", label: "YoY" }, { value: "mom", label: "MoM" }]} /></span>}>
      <TimeChart series={series} format={fmtP} height={220} baseline={0} legend={false} ariaLabel="Percentage change in new lending" />
      <ChartMeta items={[
        ["Definition", which === "yoy" ? "Volume against the same month a year earlier" : "Volume against the previous month"],
        ["Units", "% change; blank where the earlier month is missing or zero"],
        ["Source", `Calculated from ČNB ARAD ${s.arad_id}`], ["Range", rangeText(pointsSrc.filter((p) => p.value !== null))],
      ]} />
    </Panel>
  );
}

function RatePanel({ rates, months }: { rates: HFSeries[]; months: number }) {
  const series = useMemo(() => rates.map((r, i) => ({ id: r.id, label: BUSINESS[r.business], color: RATE_COLORS[i % 2], points: pts(clip(r.history, months)) })), [rates, months]);
  const fmtP = useMemo(() => (v: number) => `${fmtNum(v, 2)}%`, []);
  const main = rates.find((r) => r.business === "pure_new") ?? rates[0];
  return (
    <Panel title="Interest rate on new housing loans" subtitle="Average agreed rate, % a year, monthly" actions={<CategoryTag cat="official_rate" />}>
      <dl className="grid grid-cols-3 gap-4 border-b border-line p-3">
        {rates.map((r) => (
          <Stat key={r.id} label={`${BUSINESS[r.business]} · ${r.latest ? fmtMonth(r.latest.period) : ""}`} value={r.latest ? `${fmtNum(r.latest.value, 2)}%` : "—"}
            sub={r.derived.latest.change_1y_pp != null ? `${r.derived.latest.change_1y_pp >= 0 ? "+" : "−"}${fmtNum(Math.abs(r.derived.latest.change_1y_pp), 2)} pp on a year earlier` : undefined} />
        ))}
      </dl>
      <TimeChart series={series} format={fmtP} height={196} ariaLabel="Interest rates on new housing loans" />
      <ChartMeta items={[
        ["Definition", main.definition],
        ["Units", "% a year; one average per month"],
        ["Note", "An average across all loans agreed that month, weighted by volume; it is not a rate every borrower could get."],
        ["Source", `ČNB ARAD ${rates.map((r) => r.arad_id).join(", ")}`], ["Range", rangeText(clip(main.history, months))],
      ]} />
    </Panel>
  );
}

function CompositionPanel({ data, vols, months }: { data: HF; vols: HFSeries[]; months: number }) {
  const c = data.composition;
  const parts = useMemo(() => vols.filter((v) => v.business !== "all"), [vols]);
  const series = useMemo(() => parts.map((p) => ({ id: p.id, label: BUSINESS[p.business], color: PART_COLORS[p.business] ?? "#8b98a9",
    points: pts(clip(p.history, months)) })), [parts, months]);
  const fmtV = useMemo(() => (v: number) => fmtInt(v), []);
  return (
    <Panel title="New lending by category" subtitle="Non-overlapping parts of all new business" actions={<CategoryTag cat="calculated" />}>
      {c.available && c.shares ? (
        <table className="w-full text-[12px]">
          <caption className="px-3 pt-2 text-left text-[11px] text-muted">{c.period ? fmtMonth(c.period) : ""} · shares calculated here</caption>
          <tbody>
            {c.shares.map((x) => (
              <tr key={x.business} className="border-b border-line/60">
                <td className="px-3 py-1.5 text-ink-2">{BUSINESS[x.business]}</td>
                <td className="num px-2 text-right">{fmtInt(x.value)}</td>
                <td className="w-1/3 px-3">
                  <span aria-hidden className="block h-1.5 rounded-sm bg-panel-3"><span className="block h-full rounded-sm bg-accent/80" style={{ width: `${x.share * 100}%` }} /></span>
                </td>
                <td className="num px-3 text-right text-ink">{fmtPct(x.share, 0, false)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="px-3 pt-2 text-[12px] text-muted">{c.note}</p>}
      {parts.length > 0 && <TimeChart series={series} format={fmtV} height={200} ariaLabel="New lending by category" />}
      <ChartMeta items={[
        ["Definition", "Pure new loans (incl. top-ups) + refinancing from another institution + other new agreements (e.g. renegotiation at refixation) = all new business"],
        ["Units", parts[0]?.unit ?? "—"], ["Source", "ČNB ARAD; shares calculated here"],
      ]} />
    </Panel>
  );
}

function ComparisonPanel({ data }: { data: HF }) {
  const c = data.comparison;
  const series = useMemo(() => (c.series ?? []).map((x) => ({ id: x.id, label: `${x.label} · ${x.source}`, color: CMP_COLORS[x.id] ?? "#8b98a9",
    points: pts(x.points) })), [c]);
  const fmtI = useMemo(() => (v: number) => fmtNum(v, 0), []);
  const rows = useMemo(() => {
    if (!c.series) return [];
    const periods = [...new Set(c.series.flatMap((x) => x.yoy.filter((p) => p.value !== null).map((p) => p.period)))].sort().slice(-6).reverse();
    return periods.map((p) => ({ p, vals: c.series!.map((x) => x.yoy.find((y) => y.period === p)?.value ?? null) }));
  }, [c]);
  return (
    <Panel title="Lending and property prices" subtitle="Quarterly, each rebased to 100 in a common quarter" actions={<CategoryTag cat="calculated" />}>
      {!c.available || !c.series ? <p className="p-3 text-[12px] text-muted">{c.note}</p> : (
        <>
          <TimeChart series={series} format={fmtI} height={220} baseline={100} ariaLabel="New lending and property price indices, rebased" />
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[12px]">
              <thead className="text-[11px] tracking-wider text-muted uppercase">
                <tr><th scope="col" className="px-3 py-1 text-left font-medium">Year on year</th>
                  {c.series.map((x) => <th key={x.id} scope="col" className="px-2 py-1 text-right font-medium">{x.id === "lending" ? "Lending" : x.id === "flat_index" ? "Flats (ČSÚ)" : "Houses (Eurostat)"}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.p} className="border-t border-line/60">
                    <td className="num px-3 py-1 text-muted">{fmtQuarter(r.p)}</td>
                    {r.vals.map((v, i) => <td key={i} className="num px-2 text-right">{signedPct(v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ChartMeta items={[
            ["Definition", "Quarterly total of pure new housing loans (sum of three published months; quarters with a missing month left out) and official price indices"],
            ["Units", `Index, ${c.base ? fmtQuarter(c.base) : "base quarter"} = 100`],
            ["Sources", "ČNB ARAD (lending), ČSÚ (flat prices paid), Eurostat (house price index); rebased here, each series kept separate"],
            ["Caution", c.note],
          ]} />
        </>
      )}
      <p className="border-t border-line px-3 py-1.5 text-[11px] text-muted">Asking prices from listings are not part of this comparison: see <Link to="/real-estate?view=search" className="text-accent">Property search</Link>.</p>
    </Panel>
  );
}

function SeriesTable({ data }: { data: HF }) {
  return (
    <Panel title="Series and definitions" subtitle={data.source.transformations}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[960px] text-[12px]">
          <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
            <tr>{["Series", "ARAD code", "Official name", "Unit (as published)", "Frequency", "Observations", "ARAD updated", "Retrieved", "Status"].map((h) => (
              <th key={h} scope="col" className="px-2 py-1.5 text-left font-medium first:pl-3">{h}</th>))}</tr>
          </thead>
          <tbody>
            {data.series.map((s) => (
              <tr key={s.id} className="border-b border-line/60 align-top">
                <td className="px-3 py-1.5 text-ink">{s.name}</td>
                <td className="num px-2 py-1.5 text-ink-2">{s.arad_id}</td>
                <td className="px-2 py-1.5 text-ink-2">{s.official_name ?? "—"}</td>
                <td className="px-2 py-1.5">{s.unit_published ?? s.unit ?? "—"}</td>
                <td className="px-2 py-1.5">{s.frequency}</td>
                <td className="num px-2 py-1.5">{s.history.length ? rangeText(s.history) : "—"}</td>
                <td className="num px-2 py-1.5">{s.update_date ? fmtDate(s.update_date) : "—"}</td>
                <td className="num px-2 py-1.5">{s.retrieved_at ? fmtDateTime(s.retrieved_at) : "—"}</td>
                <td className={clsx("px-2 py-1.5", s.status === "ok" ? "text-ink-2" : "text-ink")}>
                  {s.status === "ok" ? "In use" : s.status === "pending" ? "Not retrieved" : s.status === "incompatible" ? "Excluded: definition differs" : "Not available"}
                  {s.notes && <span className="block text-[11px] text-muted">{s.notes}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-3 py-1.5 text-[11px] text-muted">Data date = the published observation month, not when it was retrieved. Usage: <a href={data.source.rules_url} target="_blank" rel="noreferrer noopener" className="text-accent">ARAD data use rules</a>.</p>
    </Panel>
  );
}

function Unavailable({ data }: { data: HF }) {
  return (
    <Panel title="Not available">
      <ul className="divide-y divide-line text-[12px]">
        {data.unavailable.map((u) => (
          <li key={u.indicator} className="px-3 py-1.5"><span className="text-ink">{u.indicator}</span> <span className="text-muted">· {u.reason}</span></li>
        ))}
      </ul>
    </Panel>
  );
}
