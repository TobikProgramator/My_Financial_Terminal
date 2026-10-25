import { Calculator } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EmptyState, fieldClass, LoadingRows, Panel, Stat } from "@/components/ui";
import { fmtCzk, fmtInt, fmtMonth, fmtNum } from "@/lib/format";
import { useHousingFinance, useRentalAnalysis } from "@/lib/hooks";
import type { ListingQuery, ListingSearch } from "@/lib/types";
import { CategoryTag, describeQuery, Histogram, ListingError, ListingFilters, ListingSource } from "./shared";

const KEYS = ["address", "radiusMeters", "district", "type", "arrangement", "livingAreaMin", "livingAreaMax"];
const DEFAULT: ListingQuery = { address: "Praha", radiusMeters: "10000", type: "apartment" };

export function RentalAnalysis() {
  const [params, setParams] = useSearchParams();
  const submitted = useMemo(() => {
    const q: ListingQuery = {};
    for (const k of KEYS) { const v = params.get(`r_${k}`); if (v) q[k] = v; }
    return Object.keys(q).length ? q : null;
  }, [params]);
  const res = useRentalAnalysis(submitted);
  const submit = (q: ListingQuery) => {
    const n = new URLSearchParams({ view: "rental" });
    for (const [k, v] of Object.entries(q)) if (KEYS.includes(k)) n.set(`r_${k}`, v);
    setParams(n);
  };
  const [area, setArea] = useState("60");
  const hf = useHousingFinance();
  const rate = hf.data?.series.find((s) => s.id === "CZ_HL_PURE_RATE" && s.latest)?.latest ?? null;

  return (
    <div className="space-y-3">
      <Panel title="Rental analysis" subtitle="Advertised rents against advertised sale prices for the same place and property type"
        actions={<span className="flex gap-1.5"><CategoryTag cat="asking_rent" /><CategoryTag cat="asking_sale" /></span>}>
        <ListingFilters key={JSON.stringify(submitted)} initial={submitted ?? DEFAULT} onSubmit={submit} lockOffer compact
          submitLabel="Analyse rents" busy={res.isFetching} />
      </Panel>

      {!submitted ? (
        <Panel>
          <EmptyState title="Choose a place and property type">
            The analysis retrieves one page of rental offers and one page of sale offers (up to 50 each): two requests of the monthly quota unless cached.
          </EmptyState>
        </Panel>
      ) : res.error ? (
        <Panel><ListingError error={res.error} onRetry={() => res.refetch()} /></Panel>
      ) : !res.data ? (
        <Panel><LoadingRows rows={8} /></Panel>
      ) : (() => {
        const d = res.data;
        const e = d.estimate;
        const a = Number(area) > 0 ? Number(area) : null;
        const calcHref = e && a ? `/real-estate?${new URLSearchParams({ view: "calculator", price: String(Math.round(e.sale_price_per_m2_median * a)),
          area: String(a), rent: String(Math.round(e.rent_per_m2_median * a)), basis: "rental" })}` : null;
        return (
          <>
            <p className="text-[12px] text-muted">{describeQuery(submitted)} · {d.rent.stats.scope}</p>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
              <Panel className="xl:col-span-5" title="Estimated gross rental yield" actions={<CategoryTag cat="calculated" />}>
                {e && e.gross_yield_pct !== null ? (
                  <div className="space-y-3 p-3">
                    <p className="num text-[22px] leading-none font-semibold text-ink">{fmtNum(e.gross_yield_pct, 1)}%</p>
                    <dl className="grid grid-cols-2 gap-3">
                      <Stat label="Median asking rent" value={`${fmtInt(e.rent_per_m2_median)} CZK/m²/mo`} sub={`${e.rent_sample} rental listings with an area`} />
                      <Stat label="Median asking price" value={`${fmtInt(e.sale_price_per_m2_median)} CZK/m²`} sub={`${e.sale_sample} sale listings with an area`} />
                    </dl>
                    <p className="text-[12px] text-muted">{e.method}</p>
                    {rate && (
                      <p className="text-[12px] text-ink-2">For context: the average rate on new housing loans was {fmtNum(rate.value, 2)}% in {fmtMonth(rate.period)} (Source: ČNB ARAD).
                        A gross yield below the borrowing rate means rent alone does not cover the interest on a fully financed purchase.</p>
                    )}
                    <p className="text-[12px] text-ink-2">A high gross yield is not by itself a good investment: vacancy, running costs, financing, taxes and the condition of the property all come off it. Use the calculator for a fuller picture.</p>
                    <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                      <label className="flex flex-col gap-1 text-[11px] font-medium tracking-wider text-muted uppercase">Flat size for the calculator (m²)
                        <input inputMode="numeric" className={`${fieldClass} w-24`} value={area} onChange={(ev) => setArea(ev.target.value.replace(/[^\d.]/g, ""))} />
                      </label>
                      {calcHref && (
                        <Link to={calcHref} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line-strong bg-panel-2 px-2.5 text-[12px] font-medium text-ink hover:bg-panel-3">
                          <Calculator className="size-3.5" />Open in calculator
                        </Link>
                      )}
                    </div>
                  </div>
                ) : (
                  <EmptyState title="Not enough comparable listings">
                    An estimate needs at least {d.min_sample} rental and {d.min_sample} sale listings with both a price and a floor area;
                    this search found {d.rent.stats.with_price_per_m2} and {d.sale.stats.with_price_per_m2}. Widen the radius or relax the filters.
                  </EmptyState>
                )}
              </Panel>
              <SamplePanel className="xl:col-span-7" title="Asking rents" s={d.rent} rent />
            </div>
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
              <Panel className="xl:col-span-5" title="Rents by layout" subtitle="Layouts with at least 3 rental listings in the sample" actions={<CategoryTag cat="asking_rent" />}>
                {d.by_layout.length === 0 ? <p className="p-3 text-[12px] text-muted">No layout has 3 or more rental listings in this sample.</p> : (
                  <table className="w-full text-[12px]">
                    <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
                      <tr><th scope="col" className="px-3 py-1.5 text-left font-medium">Layout</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Listings</th>
                        <th scope="col" className="px-3 py-1.5 text-right font-medium">Median rent / month</th></tr>
                    </thead>
                    <tbody>
                      {d.by_layout.map((r) => (
                        <tr key={r.arrangement} className="border-b border-line/60">
                          <td className="px-3 py-1.5 text-ink">{r.arrangement}</td><td className="num px-2 text-right">{r.listings}</td>
                          <td className="num px-3 text-right">{fmtCzk(r.median_rent)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Panel>
              <SamplePanel className="xl:col-span-7" title="Asking sale prices" s={d.sale} />
            </div>
            <p className="text-[11px] text-muted">No rent history is shown: the provider reports current offers, and official regional rent statistics do not exist.</p>
          </>
        );
      })()}
    </div>
  );
}

function SamplePanel({ title, s, rent, className }: { title: string; s: ListingSearch; rent?: boolean; className?: string }) {
  const unit = rent ? "CZK/m²/mo" : "CZK/m²";
  const vals = s.items.map((l) => l.price_per_m2).filter((v): v is number => v !== null);
  const st = s.stats;
  return (
    <Panel className={className} title={title} subtitle={`${st.listings} listings retrieved · ${st.with_price_per_m2} with price and area`}
      actions={<CategoryTag cat={rent ? "asking_rent" : "asking_sale"} />}>
      <div className="border-b border-line px-3 py-1.5"><ListingSource f={s.freshness} /></div>
      <dl className="grid grid-cols-3 gap-3 p-3">
        <Stat label={`Median ${unit}`} value={st.price_per_m2 ? fmtInt(st.price_per_m2.median) : "—"}
          sub={st.price_per_m2 ? `middle half ${fmtInt(st.price_per_m2.p25)}–${fmtInt(st.price_per_m2.p75)}` : `needs ${st.min_sample}+`} />
        <Stat label={rent ? "Median rent / month" : "Median price"} value={st.price ? fmtCzk(st.price.median) : "—"} />
        <Stat label="Median area" value={st.living_area ? `${fmtNum(st.living_area.median, 0)} m²` : "—"} />
      </dl>
      <Histogram values={vals} fmt={(v) => fmtInt(v)} label={`${title}, ${unit}`} />
    </Panel>
  );
}
