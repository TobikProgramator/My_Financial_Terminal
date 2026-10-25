import clsx from "clsx";
import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, fieldClass, LoadingRows, Panel } from "@/components/ui";
import { fmtCzk, fmtInt, fmtMonth, fmtNum } from "@/lib/format";
import { useHousingFinance, useRealEstate } from "@/lib/hooks";
import { analyse, drivers, sensitivity, validate, type InvestmentInputs } from "@/lib/investment";
import { CategoryTag } from "./shared";

type Key = keyof InvestmentInputs;
type Origin = { tag: "listing" | "official" | "rental" | "assumption" | "entered"; note?: string };

const FIELDS: { key: Key; label: string; unit: string; help: string }[] = [
  { key: "price", label: "Purchase price", unit: "CZK", help: "Asking price or your expected price" },
  { key: "area", label: "Floor area", unit: "m²", help: "Optional; used for price per m²" },
  { key: "monthlyRent", label: "Expected monthly rent", unit: "CZK", help: "Rent you expect to achieve, before costs" },
  { key: "downPaymentPct", label: "Down payment", unit: "% of price", help: "Own funds; CNB rules usually require at least 20% (10% for buyers under 36)" },
  { key: "ratePct", label: "Mortgage rate", unit: "% a year", help: "Fixed rate for the whole term (simplification)" },
  { key: "termYears", label: "Mortgage term", unit: "years", help: "Fully amortising, monthly payments" },
  { key: "vacancyPct", label: "Vacancy", unit: "% of rent", help: "Share of the year the flat earns no rent" },
  { key: "maintenance", label: "Maintenance", unit: "CZK / year", help: "Repairs and upkeep" },
  { key: "insuranceOther", label: "Insurance and other costs", unit: "CZK / year", help: "Insurance, property tax, building fund, management: whatever you enter" },
  { key: "purchaseCosts", label: "Purchase costs", unit: "CZK", help: "One-off: legal, valuation, agency, cadastre fees" },
];

const ORIGIN_LABEL: Record<Origin["tag"], string> = {
  listing: "From listing", official: "Official", rental: "Rental analysis", assumption: "Default assumption", entered: "Entered",
};

export function InvestmentCalculator() {
  const [params] = useSearchParams();
  const re = useRealEstate();
  const hf = useHousingFinance();
  // the ARAD rate on pure new loans fits a new purchase best; otherwise the all-new-business rate via the ECB
  const mortgage = useMemo(() => {
    const arad = hf.data?.series.find((s) => s.id === "CZ_HL_PURE_RATE" && s.latest)?.latest;
    if (arad) return { value: arad.value, period: arad.period, label: "ČNB ARAD, pure new housing loans" };
    const ecb = re.data?.mortgage_rate;
    return ecb ? { value: ecb.value, period: ecb.period, label: "ČNB via ECB, all new housing loans" } : null;
  }, [hf.data, re.data]);
  const fromRental = params.get("basis") === "rental";

  const initial = useMemo(() => {
    const num = (k: string) => { const v = Number(params.get(k)); return Number.isFinite(v) && v > 0 ? v : null; };
    const price = num("price");
    const vals: InvestmentInputs = {
      price, area: num("area"), monthlyRent: num("rent"), downPaymentPct: 20,
      ratePct: mortgage?.value ?? 5, termYears: 30, vacancyPct: 5,
      maintenance: price ? Math.round(price * 0.005) : 0, insuranceOther: 0, purchaseCosts: 0,
    };
    const src = fromRental ? "rental" : "listing";
    const origins: Record<Key, Origin> = {
      price: price ? { tag: src } : { tag: "entered" },
      area: num("area") ? { tag: src } : { tag: "entered" },
      monthlyRent: num("rent") ? { tag: src, note: fromRental ? "median asking rent per m² × area" : undefined } : { tag: "entered" },
      downPaymentPct: { tag: "assumption" },
      ratePct: mortgage ? { tag: "official", note: `${mortgage.label}, average for ${fmtMonth(mortgage.period)}` } : { tag: "assumption" },
      termYears: { tag: "assumption" }, vacancyPct: { tag: "assumption" },
      maintenance: { tag: "assumption", note: price ? "0.5% of price a year" : undefined },
      insuranceOther: { tag: "assumption" }, purchaseCosts: { tag: "assumption" },
    };
    return { vals, origins };
  }, [params, mortgage, fromRental]);

  const [key, setKey] = useState(0); // remount the form to reset it
  // wait for the official rate once, so a late answer never remounts the form over what the user typed
  if (re.isLoading || hf.isLoading) return <Panel><LoadingRows rows={8} /></Panel>;
  return <CalculatorForm key={`${key}-${params.toString()}`} initial={initial} title={params.get("title")}
    offerId={params.get("offer")} onReset={() => setKey((k) => k + 1)} />;
}

function CalculatorForm({ initial, title, offerId, onReset }: {
  initial: { vals: InvestmentInputs; origins: Record<Key, Origin> }; title: string | null; offerId: string | null; onReset: () => void;
}) {
  const [text, setText] = useState<Record<Key, string>>(() =>
    Object.fromEntries(FIELDS.map((f) => [f.key, initial.vals[f.key] === null ? "" : String(initial.vals[f.key])])) as Record<Key, string>);
  const [origins, setOrigins] = useState(initial.origins);
  const inputs: InvestmentInputs = useMemo(() => {
    const n = (k: Key) => (text[k].trim() === "" ? null : Number(text[k].replace(",", ".")));
    return {
      price: n("price"), area: n("area"), monthlyRent: n("monthlyRent"),
      downPaymentPct: n("downPaymentPct") ?? NaN, ratePct: n("ratePct") ?? NaN, termYears: n("termYears") ?? NaN,
      vacancyPct: n("vacancyPct") ?? 0, maintenance: n("maintenance") ?? 0, insuranceOther: n("insuranceOther") ?? 0,
      purchaseCosts: n("purchaseCosts") ?? 0,
    };
  }, [text]);
  const errors = validate(inputs);
  const r = analyse(inputs);
  const sens = useMemo(() => r ? { rate: sensitivity(inputs, "ratePct"), rent: sensitivity(inputs, "monthlyRent"), vac: sensitivity(inputs, "vacancyPct") } : null, [inputs, r]);
  const drv = useMemo(() => (r ? drivers(inputs) : []), [inputs, r]);
  const change = (k: Key, v: string) => { setText((t) => ({ ...t, [k]: v })); setOrigins((o) => ({ ...o, [k]: { tag: "entered" } })); };

  const money = (v: number) => fmtCzk(Math.round(v));
  const signedMoney = (v: number) => <span className={v >= 0 ? "text-up" : "text-down"}>{v >= 0 ? "" : "−"}{fmtCzk(Math.abs(Math.round(v)))}</span>;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-12">
        <Panel className="xl:col-span-5" title="Assumptions" subtitle={title ? `For: ${title}` : offerId ? `Listing ${offerId}` : "Enter your own figures or open a listing"}
          actions={<Button size="sm" variant="ghost" onClick={onReset}><RotateCcw className="size-3.5" />Reset</Button>}>
          <form className="divide-y divide-line/60" onSubmit={(e) => e.preventDefault()} aria-label="Investment assumptions">
            {FIELDS.map((f) => {
              const o = origins[f.key];
              const err = errors[f.key];
              const id = `calc-${f.key}`;
              return (
                <div key={f.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 px-3 py-1.5">
                  <label htmlFor={id} className="text-[12px] text-ink" data-tip={f.help}>{f.label} <span className="text-muted">· {f.unit}</span></label>
                  <input id={id} inputMode="decimal" aria-invalid={!!err} aria-describedby={err ? `${id}-err` : undefined}
                    className={clsx(fieldClass, "num w-36 text-right", err && "border-down")}
                    value={text[f.key]} onChange={(e) => change(f.key, e.target.value)} />
                  <span className="text-[11px] text-muted">
                    <span className={clsx(o.tag === "assumption" ? "text-ink-2" : o.tag === "entered" ? "text-muted" : "text-accent")}>{ORIGIN_LABEL[o.tag]}</span>
                    {o.note && <> · {o.note}</>}
                  </span>
                  {err && <span id={`${id}-err`} role="alert" className="text-right text-[11px] text-down">{err}</span>}
                </div>
              );
            })}
          </form>
          <p className="border-t border-line px-3 py-2 text-[11px] text-muted">
            Not included unless you enter them: income tax, rent growth, price change, refurbishment, letting fees, and a rate change when the fixation ends.
          </p>
        </Panel>

        <Panel className="xl:col-span-7" title="Results" subtitle="Estimates, not a forecast or investment advice" actions={<CategoryTag cat="calculated" />}>
          {!r ? (
            <p role="status" className="p-6 text-center text-[12px] text-muted">Complete the highlighted inputs to see results.</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4" aria-label="Key results">
                {([
                  ["Cash flow / month", signedMoney(r.monthlyCashFlow), "after the mortgage payment", "(NOI − 12 × payment) ÷ 12"],
                  ["Gross yield", `${fmtNum(r.grossYieldPct, 2)}%`, "rent ÷ price", "Gross annual rent ÷ price"],
                  ["Net yield", `${fmtNum(r.netYieldPct, 2)}%`, "before financing", "NOI ÷ (price + purchase costs)"],
                  ["Cash-on-cash", r.cashOnCashPct !== null
                    ? <span className={r.cashOnCashPct >= 0 ? "text-up" : "text-down"}>{fmtNum(r.cashOnCashPct, 2)}%</span> : "— (no own funds)",
                   "on your own funds", "(NOI − annual debt service) ÷ initial cash"],
                ] as [string, React.ReactNode, string, string][]).map(([k, v, sub, def]) => (
                  <div key={k} className="bg-panel px-3 py-2.5">
                    <dt className="text-[11px] font-medium tracking-wider text-muted uppercase"><span data-tip={def}>{k}</span></dt>
                    <dd className="num mt-0.5 text-[18px] leading-tight text-ink">{v}</dd>
                    <dd className="text-[11px] text-muted">{sub}</dd>
                  </div>
                ))}
              </dl>
              <dl className="grid grid-cols-1 text-[12px] sm:grid-cols-2">
                {([
                  ["Price per m²", r.pricePerM2 !== null ? `${fmtInt(r.pricePerM2)} CZK/m²` : "— (no floor area)", "Price ÷ floor area"],
                  ["Gross annual rent", money(r.grossAnnualRent), "Monthly rent × 12"],
                  ["Vacancy loss", money(r.vacancyLoss), "Gross rent × vacancy"],
                  ["Operating expenses", money(r.operatingExpenses), "Maintenance + insurance and other costs"],
                  ["Net operating income", signedMoney(r.noi), "Gross rent − vacancy − operating expenses"],
                  ["Mortgage principal", money(r.principal), "Price − down payment"],
                  ["Monthly mortgage payment", money(r.monthlyPayment), "Annuity: P·r ÷ (1 − (1 + r)^−n)"],
                  ["Initial cash required", money(r.initialCash), "Down payment + purchase costs"],
                ] as [string, React.ReactNode, string][]).map(([k, v, def]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3 border-b border-line/60 px-3 py-1.5 odd:sm:border-r">
                    <dt className="text-ink-2" data-tip={def}>{k}</dt><dd className="num text-right text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="p-3">
                <h3 className="text-[12px] font-semibold text-ink">What moves the result most</h3>
                <p className="text-[11px] text-muted">Change in monthly cash flow under a standard shock to each assumption.</p>
                <ul className="mt-2 space-y-1 text-[12px]">
                  {drv.map((d) => {
                    const max = Math.max(...drv.map((x) => Math.abs(x.cashFlowChange)), 1);
                    return (
                      <li key={d.label} className="grid grid-cols-[150px_1fr_110px] items-center gap-2">
                        <span className="text-ink-2">{d.label} <span className="text-muted">{d.shock}</span></span>
                        <span aria-hidden className="h-1.5 rounded-sm bg-panel-3">
                          <span className={clsx("block h-full rounded-sm", d.cashFlowChange < 0 ? "bg-down/80" : "bg-up/80")} style={{ width: `${(Math.abs(d.cashFlowChange) / max) * 100}%` }} />
                        </span>
                        <span className="num text-right">{signedMoney(d.cashFlowChange)} / mo</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </Panel>
      </div>

      {sens && (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <SensitivityTable title="Mortgage rate" rows={sens.rate.map((x) => ({ label: `${fmtNum(x.value, 2)}%`, delta: x.label, base: x.base, payment: x.result?.monthlyPayment, cash: x.result?.monthlyCashFlow, yieldPct: x.result?.cashOnCashPct ?? null }))} third="Cash-on-cash" />
          <SensitivityTable title="Rent" rows={sens.rent.map((x) => ({ label: fmtInt(x.value), delta: x.label, base: x.base, payment: x.result?.grossYieldPct, cash: x.result?.monthlyCashFlow, yieldPct: x.result?.netYieldPct ?? null }))} second="Gross yield" third="Net yield" pctSecond />
          <SensitivityTable title="Vacancy" rows={sens.vac.map((x) => ({ label: x.label, delta: "", base: x.base, payment: x.result?.noi, cash: x.result?.monthlyCashFlow, yieldPct: x.result?.netYieldPct ?? null }))} second="NOI / yr" third="Net yield" unit="CZK, NOI a year" />
        </div>
      )}
      <p className="text-[11px] text-muted">All outputs are estimates from the inputs above. They are not a guarantee of returns and not professional investment, tax or mortgage advice.</p>
    </div>
  );
}

function SensitivityTable({ title, rows, second = "Payment", third, pctSecond, unit = "CZK a month" }: {
  title: string; rows: { label: string; delta: string; base: boolean; payment?: number; cash?: number; yieldPct: number | null }[];
  second?: string; third: string; pctSecond?: boolean; unit?: string;
}) {
  const th = "px-2 py-1.5 text-right font-medium whitespace-nowrap";
  return (
    <Panel title={`Sensitivity: ${title.toLowerCase()}`} subtitle={`Only ${title.toLowerCase()} varies · ${unit}`} actions={<CategoryTag cat="calculated" />}>
      <table className="w-full text-[12px]">
        <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
          <tr><th scope="col" className="px-3 py-1.5 text-left font-medium whitespace-nowrap">{title}</th><th scope="col" className={th}>{second}</th>
            <th scope="col" className={th}>Cash flow</th><th scope="col" className={clsx(th, "pr-3")}>{third}</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={clsx("border-b border-line/60", r.base && "bg-panel-3")}>
              <td className="num px-3 py-1.5 whitespace-nowrap">
                {r.label}
                <span className="ml-1.5 text-[11px] text-muted">{r.base ? "base" : r.delta}</span>
              </td>
              <td className="num px-2 text-right">{r.payment === undefined ? "—" : pctSecond ? `${fmtNum(r.payment, 2)}%` : fmtInt(r.payment)}</td>
              <td className={clsx("num px-2 text-right", (r.cash ?? 0) < 0 ? "text-down" : "text-up")}>{r.cash === undefined ? "—" : fmtInt(r.cash)}</td>
              <td className="num px-3 text-right">{r.yieldPct === null ? "—" : `${fmtNum(r.yieldPct, 2)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
