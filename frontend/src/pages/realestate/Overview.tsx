import { Trash2 } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button, EmptyState, LoadingRows, Panel, SourceBadge, Stat } from "@/components/ui";
import { fmtCzk, fmtDate, fmtInt, fmtMonth, fmtNum, fmtPct, fmtQuarter } from "@/lib/format";
import { useDeleteSavedProperty, useHousingFinance, useRealEstate, useRecentListings, useSavedProperties } from "@/lib/hooks";
import type { ListingQuery } from "@/lib/types";
import { Results, searchHref } from "./PropertySearch";
import { CategoryTag, DEFAULT_QUERY, describeQuery, ListingFilters, offerLabel } from "./shared";

/** Czech market at a glance. Makes no listing request on its own: it shows what is already cached. */
export function Overview() {
  const navigate = useNavigate();
  const re = useRealEstate();
  const hf = useHousingFinance();
  const lending = hf.data?.series.find((s) => s.id === "CZ_HL_PURE_VOL" && s.latest);
  const recent = useRecentListings();
  const last = recent.data?.items[0];
  const n = re.data?.national;
  const run = (q: ListingQuery) => navigate(searchHref(q));

  return (
    <div className="space-y-3">
      <Panel title="Official statistics" subtitle="Completed purchases, price indices and mortgage rates"
        actions={<span className="flex flex-wrap items-center gap-1.5"><CategoryTag cat="transactions" /><CategoryTag cat="index" /><CategoryTag cat="official_rate" />
          <Link to="/real-estate?view=market" className="text-[12px] text-ink-2 hover:text-ink">Market analysis →</Link></span>}>
        {re.isLoading ? <LoadingRows rows={2} /> : !re.data || !n ? (
          <p className="p-3 text-[12px] text-muted">Official statistics are not loaded yet (see Data &amp; sources).</p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-4 p-3 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label={`Flats / m² paid · ${n.price_year ?? ""}`} value={fmtCzk(n.flat_price_m2)}
                sub={n.flat_price_change_1y !== null ? `${fmtPct(n.flat_price_change_1y, 1)} on a year earlier` : undefined} tip="ČSÚ, land-registry transactions, Czechia" />
              <Stat label={`Houses / m² paid · ${n.price_year ?? ""}`} value={fmtCzk(n.house_price_m2)} />
              <Stat label="Flat price index" value={n.flat_index !== null ? fmtNum(n.flat_index, 1) : "—"}
                sub={n.flat_index_period ? `${fmtQuarter(n.flat_index_period)} · ${fmtPct(n.flat_index_change_1y, 1)} 1Y` : undefined} />
              {re.data.hpi && <Stat label="House price index" value={fmtNum(re.data.hpi.value, 1)}
                sub={`${fmtQuarter(re.data.hpi.period)} · ${fmtPct(re.data.hpi.change_1y, 1)} 1Y`} tip="Eurostat, all dwellings, 2015 = 100" />}
              <Stat label="New mortgage rate" value={re.data.mortgage_rate ? `${fmtNum(re.data.mortgage_rate.value, 2)}%` : "—"}
                sub={re.data.mortgage_rate ? fmtMonth(re.data.mortgage_rate.period) : "not available"} />
              <Stat label={`Price / income · ${n.price_to_income_year ?? ""}`} value={n.price_to_income !== null ? `${fmtNum(n.price_to_income, 1)} years` : "—"} />
            </dl>
            {lending?.latest && (
              <p className="border-t border-line px-3 py-1.5 text-[12px] text-ink-2">
                New housing loans, pure new, {fmtMonth(lending.latest.period)}: <span className="num text-ink">{fmtInt(lending.latest.value)} {lending.unit}</span>
                {lending.derived.latest.yoy != null && <> ({fmtPct(lending.derived.latest.yoy, 1)} on a year earlier)</>} · Source: ČNB ARAD ·{" "}
                <Link to="/real-estate?view=finance" className="text-accent">Housing finance →</Link>
              </p>
            )}
            <div className="border-t border-line px-3 py-1.5"><SourceBadge p={re.data.provenance} /></div>
          </>
        )}
      </Panel>

      {recent.isLoading ? <Panel><LoadingRows rows={6} /></Panel> : last ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-ink">Latest retrieved listings <span className="font-normal text-muted">· {describeQuery(last.query)}</span></h2>
            <span className="flex gap-2">
              <Link to={searchHref(last.query)} className="text-[12px] text-ink-2 hover:text-ink">Open in Property search →</Link>
            </span>
          </div>
          <Results data={last} pageIdx={0} onOpen={(id) => navigate(`${searchHref(last.query)}&listing=${encodeURIComponent(id)}`)} />
          {recent.data!.items.length > 1 && (
            <p className="text-[12px] text-muted">Other cached searches: {recent.data!.items.slice(1).map((s, i) => (
              <span key={i}>{i > 0 && " · "}<Link to={searchHref(s.query)} className="text-ink-2 hover:text-ink">{describeQuery(s.query)}</Link></span>))}</p>
          )}
        </div>
      ) : (
        <Panel title="Find listings" subtitle="No listings retrieved yet" actions={<CategoryTag cat="asking_sale" />}>
          <ListingFilters initial={DEFAULT_QUERY} onSubmit={run} compact submitLabel="Search listings" />
        </Panel>
      )}

      <SavedPanel />
    </div>
  );
}

function SavedPanel() {
  const saved = useSavedProperties();
  const del = useDeleteSavedProperty();
  const items = saved.data?.items ?? [];
  return (
    <Panel title="Saved properties" subtitle="Figures as they were when saved; open a listing for its current state">
      {saved.isLoading ? <LoadingRows rows={2} /> : items.length === 0 ? (
        <EmptyState title="No saved properties">Open a listing in Property search and choose Save.</EmptyState>
      ) : (
        <table className="w-full text-[12px]">
          <thead className="border-b border-line text-[11px] tracking-wider text-muted uppercase">
            <tr><th scope="col" className="px-3 py-1.5 text-left font-medium">Listing</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Price</th>
              <th scope="col" className="px-2 py-1.5 text-right font-medium">Area</th><th scope="col" className="px-2 py-1.5 text-right font-medium">Saved</th>
              <th scope="col" className="px-3 py-1.5"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-b border-line/60">
                <td className="max-w-[420px] px-3 py-1.5">
                  <Link to={`/real-estate?view=search&listing=${encodeURIComponent(p.offer_id)}`} className="block truncate font-medium text-ink hover:text-accent">{p.title ?? p.offer_id}</Link>
                  <span className="block truncate text-[11px] text-muted">{[offerLabel(p.offer_type), p.location].filter(Boolean).join(" · ")}</span>
                </td>
                <td className="num px-2 text-right">{p.price_total !== null ? fmtInt(p.price_total) : "—"}</td>
                <td className="num px-2 text-right">{p.living_area !== null ? `${fmtNum(p.living_area, 0)} m²` : "—"}</td>
                <td className="num px-2 text-right text-muted">{fmtDate(p.saved_at)}</td>
                <td className="px-3 text-right">
                  <Button size="sm" variant="ghost" aria-label={`Remove ${p.title ?? p.offer_id}`} onClick={() => del.mutate(p.id)} disabled={del.isPending}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
