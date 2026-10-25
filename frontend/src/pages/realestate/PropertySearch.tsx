import clsx from "clsx";
import { ArrowLeft, Bookmark, BookmarkCheck, Calculator, ExternalLink, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { TimeChart } from "@/components/charts/TimeChart";
import { Button, EmptyState, fieldClass, LoadingRows, Panel, SortHeader, Stat } from "@/components/ui";
import { fmtCzk, fmtDate, fmtDateTime, fmtInt, fmtNum, SERIES_COLORS } from "@/lib/format";
import { useListing, useListings, useRefreshListings, useSavedProperties, useSaveProperty } from "@/lib/hooks";
import type { Listing, ListingDetail, ListingQuery, ListingSearch } from "@/lib/types";
import {
  BUILDING_TYPES, CategoryTag, ChartMeta, DEFAULT_QUERY, describeQuery, FEATURE_LABEL, fmtLocation, Histogram, ListingError,
  ListingFilters, ListingSource, offerLabel, OWNERSHIP, ppm2Unit, PROPERTY_STATES, typeLabel,
} from "./shared";

/** Filter keys kept in the URL for a submitted search (the cursor stays in component state). */
const QUERY_KEYS = ["address", "radiusMeters", "district", "neighborhood", "offerType", "type", "arrangement", "priceMin", "priceMax",
  "livingAreaMin", "livingAreaMax", "floorMin", "floorMax", "buildingType", "propertyState", "ownership", "sort", "limit"];

export function queryFromParams(p: URLSearchParams): ListingQuery | null {
  const q: ListingQuery = {};
  for (const k of QUERY_KEYS) { const v = p.get(k); if (v) q[k] = v; }
  return Object.keys(q).length ? q : null;
}

export function searchHref(q: ListingQuery): string {
  return `/real-estate?${new URLSearchParams({ view: "search", ...q })}`;
}

const priceText = (l: Pick<Listing, "price_total" | "price_note" | "offer_type">) =>
  l.price_total !== null ? `${fmtInt(l.price_total)}${l.offer_type === "rent" ? " / mo" : ""}` : l.price_note === "listed as 0" ? "on request" : "—";

export function PropertySearch() {
  const [params, setParams] = useSearchParams();
  const submitted = useMemo(() => queryFromParams(params), [params]);
  const listingId = params.get("listing");
  const [cursors, setCursors] = useState<(string | null)[]>([null]); // page stack; cursor for each page
  const [pageIdx, setPageIdx] = useState(0);
  const pageQuery = useMemo(() => submitted ? { ...submitted, ...(cursors[pageIdx] ? { cursor: cursors[pageIdx]! } : {}) } : null,
    [submitted, cursors, pageIdx]);
  const res = useListings(pageQuery);
  const refresh = useRefreshListings();

  const submit = (q: ListingQuery) => {
    setCursors([null]); setPageIdx(0);
    const n = new URLSearchParams({ view: "search", ...q });
    setParams(n);
  };
  const openListing = (id: string | null) => {
    const n = new URLSearchParams(params);
    if (id) n.set("listing", id); else n.delete("listing");
    setParams(n);
  };

  if (listingId) return <ListingDetailView id={listingId} onBack={() => openListing(null)} />;

  const data = refresh.data && pageQuery && JSON.stringify(refresh.variables) === JSON.stringify(pageQuery) ? refresh.data : res.data;
  return (
    <div className="space-y-3">
      <Panel title="Search listings" subtitle="Advertised offers from Czech property portals, deduplicated by Realitní pes"
        actions={<CategoryTag cat={submitted?.offerType === "rent" ? "asking_rent" : "asking_sale"} />}>
        <ListingFilters key={JSON.stringify(submitted)} initial={submitted ?? DEFAULT_QUERY} onSubmit={submit} busy={res.isFetching} />
      </Panel>

      {!submitted ? (
        <Panel>
          <EmptyState title="Set the filters and search">
            Nothing is requested until you search: listing requests count against a small monthly quota. Results are cached for 24 hours and shared across this app.
          </EmptyState>
        </Panel>
      ) : res.error && !data ? (
        <Panel><ListingError error={res.error} onRetry={() => res.refetch()} /></Panel>
      ) : !data ? (
        <Panel><LoadingRows rows={10} /></Panel>
      ) : (
        <Results data={data} pageIdx={pageIdx} loading={res.isFetching}
          onNext={data.pagination.next_cursor ? () => {
            const next = data.pagination.next_cursor!;
            setCursors((c) => [...c.slice(0, pageIdx + 1), next]);
            setPageIdx(pageIdx + 1);
          } : undefined}
          onPrev={pageIdx > 0 ? () => setPageIdx(pageIdx - 1) : undefined}
          onRefresh={() => pageQuery && refresh.mutate(pageQuery)} refreshing={refresh.isPending}
          refreshError={refresh.error}
          onOpen={openListing} />
      )}
    </div>
  );
}

type SortKey = "price_total" | "living_area" | "price_per_m2" | "first_seen_at" | "last_changed_at";

export function Results({ data, pageIdx, onNext, onPrev, onRefresh, refreshing, refreshError, onOpen, loading }: {
  data: ListingSearch; pageIdx: number; onNext?: () => void; onPrev?: () => void; onRefresh?: () => void; refreshing?: boolean;
  refreshError?: unknown; onOpen: (id: string) => void; loading?: boolean;
}) {
  const [sort, setSort] = useState<SortKey | null>(null);
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [text, setText] = useState("");
  const unit = ppm2Unit(data.query.offerType);
  const rows = useMemo(() => {
    const t = text.trim().toLowerCase();
    let r = data.items.filter((l) => !t || [l.title, l.city, l.district, l.neighborhood, l.street, l.arrangement].some((x) => x?.toLowerCase().includes(t)));
    if (sort) {
      r = [...r].sort((a, b) => {
        const av = a[sort], bv = b[sort];
        if (av === null && bv === null) return 0;
        if (av === null) return 1; // missing values last, whatever the order
        if (bv === null) return -1;
        const cmp = typeof av === "string" ? av.localeCompare(bv as string) : (av as number) - (bv as number);
        return order === "asc" ? cmp : -cmp;
      });
    }
    return r;
  }, [data.items, sort, order, text]);
  const onSort = (k: string) => {
    if (k === sort) setOrder(order === "asc" ? "desc" : "asc"); else { setSort(k as SortKey); setOrder("desc"); }
  };
  const ppm2 = data.items.map((l) => l.price_per_m2).filter((v): v is number => v !== null);
  const s = data.stats;

  return (
    <div className="grid grid-cols-1 gap-3 2xl:grid-cols-12">
      <Panel className="2xl:col-span-9" title={`${data.items.length} listing${data.items.length === 1 ? "" : "s"} · page ${pageIdx + 1}`}
        subtitle={describeQuery(data.query)}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <input aria-label="Filter the retrieved listings" placeholder="Filter this page…" className={clsx(fieldClass, "w-44")}
              value={text} onChange={(e) => setText(e.target.value)} />
            {onRefresh && (
              <Button size="sm" variant="ghost" onClick={onRefresh} disabled={refreshing}
                data-tip="Re-run this page against the provider: uses one request of the monthly quota">
                <RefreshCw className={clsx("size-3.5", refreshing && "animate-spin")} />Refresh
              </Button>
            )}
          </span>
        }>
        <div className="border-b border-line px-3 py-1.5"><ListingSource f={data.freshness} /></div>
        {refreshError != null && <div className="border-b border-line"><ListingError error={refreshError} /></div>}
        {data.items.length === 0 ? (
          <EmptyState title="No listings match these filters">
            The provider found no live offers for this search. Widen the radius, remove a filter or try another place.
          </EmptyState>
        ) : (
          <div className={clsx("overflow-x-auto", loading && "opacity-60")}>
            <table className="w-full min-w-[900px] text-[12px]">
              <thead className="border-b border-line">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-left text-[11px] font-medium tracking-wider text-muted uppercase">Listing</th>
                  <th scope="col" className="px-2 py-1.5 text-left text-[11px] font-medium tracking-wider text-muted uppercase">Type</th>
                  <SortHeader label={data.query.offerType === "rent" ? "Rent CZK" : "Price CZK"} k="price_total" sort={sort ?? ""} order={order} onSort={onSort} />
                  <SortHeader label="Area m²" k="living_area" sort={sort ?? ""} order={order} onSort={onSort} />
                  <SortHeader label={unit} k="price_per_m2" sort={sort ?? ""} order={order} onSort={onSort} tip="Only when both price and floor area are published" />
                  <SortHeader label="Listed" k="first_seen_at" sort={sort ?? ""} order={order} onSort={onSort} tip="First seen on any portal" />
                  <SortHeader label="Changed" k="last_changed_at" sort={sort ?? ""} order={order} onSort={onSort} />
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} className="border-b border-line/60 hover:bg-panel-2">
                    <td className="max-w-[380px] px-3 py-1.5">
                      <button onClick={() => onOpen(l.id)} className="block max-w-full truncate text-left font-medium text-ink hover:text-accent"
                        data-tip="Open the listing (one request unless cached)">{l.title ?? "Untitled listing"}</button>
                      <span className="block truncate text-[11px] text-muted">{fmtLocation(l)}</span>
                    </td>
                    <td className="px-2 whitespace-nowrap text-ink-2">{[typeLabel(l.type), l.arrangement].filter(Boolean).join(" · ") || "—"}</td>
                    <td className={clsx("num px-2 text-right", l.price_total === null ? "text-muted" : "text-ink")}>{priceText(l)}</td>
                    <td className={clsx("num px-2 text-right", l.living_area === null && "text-muted")}>{l.living_area !== null ? fmtNum(l.living_area, 0) : "—"}</td>
                    <td className={clsx("num px-2 text-right", l.price_per_m2 === null && "text-muted")}>{fmtInt(l.price_per_m2)}</td>
                    <td className="num px-2 text-right text-muted">{fmtDate(l.first_seen_at, false)}</td>
                    <td className="num px-2 text-right text-muted">{fmtDate(l.last_changed_at, false)}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={7} className="px-3 py-4 text-center text-muted">No listing on this page matches “{text}”.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2 text-[11px] text-muted">
          <Button size="sm" variant="ghost" onClick={onPrev} disabled={!onPrev}>Previous page</Button>
          <Button size="sm" variant="ghost" onClick={onNext} disabled={!onNext}
            data-tip={onNext ? "Fetches the next page: one request of the monthly quota unless cached" : "No more results"}>Next page</Button>
          <span className="ml-auto">Sorting and the text filter apply to the listings on this page only. “—” = not published by the portal.</span>
        </div>
      </Panel>

      <Panel className="2xl:col-span-3" title="This page in numbers" subtitle={s.scope} actions={<CategoryTag cat="calculated" />}>
        <dl className="grid grid-cols-2 gap-3 p-3 2xl:grid-cols-1">
          <Stat label="Listings" value={fmtInt(s.listings)} sub={`${s.with_price} with a price · ${s.with_area} with an area`} />
          <Stat label={`Median ${unit}`} value={s.price_per_m2 ? fmtInt(s.price_per_m2.median) : "—"}
            sub={s.price_per_m2 ? `middle half ${fmtInt(s.price_per_m2.p25)}–${fmtInt(s.price_per_m2.p75)}` : `needs ${s.min_sample}+ listings with price and area`} />
          <Stat label={data.query.offerType === "rent" ? "Median rent" : "Median asking price"} value={s.price ? fmtCzk(s.price.median) : "—"}
            sub={s.price ? `range ${fmtInt(s.price.min)}–${fmtInt(s.price.max)}` : undefined} />
          <Stat label="Median floor area" value={s.living_area ? `${fmtNum(s.living_area.median, 0)} m²` : "—"} />
        </dl>
        <p className="px-3 text-[11px] font-medium text-ink-2">Distribution of {unit} on this page</p>
        <Histogram values={ppm2} fmt={(v) => fmtInt(v)} label={`Distribution of ${unit}`} />
        <p className="px-3 pb-2 text-[11px] text-muted">A sample of what is advertised, ordered by {data.query.sort === "-lastChangedAt" ? "last change" : "listing date"}; not the market as a whole and not transaction prices.</p>
      </Panel>
    </div>
  );
}

function ListingDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, error, isLoading, refetch } = useListing(id);
  const saved = useSavedProperties();
  const save = useSaveProperty();
  const isSaved = saved.data?.items.some((p) => p.offer_id === id);
  return (
    <div className="space-y-3">
      <Button variant="ghost" onClick={onBack}><ArrowLeft className="size-3.5" />Back to results</Button>
      {error ? <Panel><ListingError error={error} onRetry={() => refetch()} /></Panel>
        : isLoading || !data ? <Panel><LoadingRows rows={10} /></Panel>
        : <DetailBody o={data.offer} freshness={data.freshness} isSaved={!!isSaved} saving={save.isPending}
            onSave={() => save.mutate({ offer_id: data.offer.id, offer_type: data.offer.offer_type, title: data.offer.title,
              location: fmtLocation(data.offer), price_total: data.offer.price_total, living_area: data.offer.living_area })} />}
    </div>
  );
}

function DetailBody({ o, freshness, isSaved, saving, onSave }: {
  o: ListingDetail; freshness: Parameters<typeof ListingSource>[0]["f"]; isSaved: boolean; saving: boolean; onSave: () => void;
}) {
  const [full, setFull] = useState(false);
  const history = useMemo(() => o.price_history.filter((h) => h.points.length).map((h, i) => ({
    id: h.site_id, label: h.site_id, color: SERIES_COLORS[i % SERIES_COLORS.length],
    points: h.points.map((p) => ({ t: p.at.slice(0, 10), v: p.price })),
  })), [o]);
  const fmtP = useMemo(() => (v: number) => fmtInt(v), []);
  const calcHref = `/real-estate?${new URLSearchParams({ view: "calculator", ...(o.price_total && o.offer_type === "sale" ? { price: String(o.price_total) } : {}),
    ...(o.living_area ? { area: String(o.living_area) } : {}), ...(o.offer_type === "rent" && o.price_total ? { rent: String(o.price_total) } : {}),
    offer: o.id, title: o.title ?? "" })}`;
  const rows: [string, string | null][] = [
    ["Offer", offerLabel(o.offer_type)], ["Property", [typeLabel(o.type), o.subtype].filter(Boolean).join(" · ") || null],
    ["Layout", o.arrangement], ["Floor area", o.living_area !== null ? `${fmtNum(o.living_area, 0)} m²` : null],
    ["Plot", o.land_area !== null ? `${fmtInt(o.land_area)} m²` : null],
    ["Floor", o.floor !== null ? `${o.floor === 0 ? "ground" : o.floor}${o.floor_count !== null ? ` of ${o.floor_count}` : ""}` : null],
    ["Building", o.building_type ? BUILDING_TYPES[o.building_type] ?? o.building_type : null],
    ["Condition", o.property_state ? PROPERTY_STATES[o.property_state] ?? o.property_state : null],
    ["Ownership", o.ownership ? OWNERSHIP[o.ownership] ?? o.ownership : null], ["Furnished", o.equipment],
    ["Energy class", o.energy_class], ["Heating", o.heating_source],
    ["Features", o.features.length ? o.features.map((f) => FEATURE_LABEL[f] ?? f).join(", ") : null],
    ["Location", fmtLocation(o)], ["District", o.district], ["Region", o.region], ["Postcode", o.postal_code],
    ["First seen", fmtDateTime(o.first_seen_at)], ["Last changed", fmtDateTime(o.last_changed_at)],
    ["Status", o.is_live ? "Advertised" : "No longer advertised"],
  ];
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
      <Panel className="xl:col-span-7" title={o.title ?? "Untitled listing"} subtitle={fmtLocation(o)}
        actions={<span className="flex gap-1.5">
          <Button size="sm" onClick={onSave} disabled={isSaved || saving}>
            {isSaved ? <BookmarkCheck className="size-3.5" /> : <Bookmark className="size-3.5" />}{isSaved ? "Saved" : "Save"}
          </Button>
          <Link to={calcHref} className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-line-strong bg-panel-2 px-2.5 text-[12px] font-medium text-ink hover:bg-panel-3">
            <Calculator className="size-3.5" />Analyse
          </Link>
        </span>}>
        <div className="border-b border-line px-3 py-1.5"><ListingSource f={freshness} /></div>
        <dl className="grid grid-cols-2 gap-4 border-b border-line p-3 sm:grid-cols-3">
          <Stat label={o.offer_type === "rent" ? "Asking rent / month" : "Asking price"} value={o.price_total !== null ? fmtCzk(o.price_total) : o.price_note === "listed as 0" ? "On request" : "Not published"} />
          <Stat label={`Price per m² (${ppm2Unit(o.offer_type)})`} value={o.price_per_m2 !== null ? fmtInt(o.price_per_m2) : "—"}
            sub={o.price_per_m2 === null ? "needs price and floor area" : undefined} />
          <Stat label="Floor area" value={o.living_area !== null ? `${fmtNum(o.living_area, 0)} m²` : "—"} />
        </dl>
        <dl className="grid grid-cols-1 gap-x-6 p-3 text-[12px] sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-line/50 py-1">
              <dt className="text-muted">{k}</dt><dd className={clsx("text-right", v ? "text-ink" : "text-muted")}>{v ?? "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-line p-3">
          <h3 className="text-[12px] font-semibold text-ink">Description</h3>
          {o.description ? (
            <>
              <p lang="cs" className={clsx("mt-1 max-w-prose text-[12px] leading-relaxed whitespace-pre-line text-ink-2", !full && "line-clamp-6")}>{o.description}</p>
              <button className="mt-1 text-[12px] text-accent" onClick={() => setFull(!full)}>{full ? "Show less" : "Show full text"}</button>
            </>
          ) : <p className="mt-1 text-[12px] text-muted">No description published.</p>}
          <p className="mt-2 text-[11px] text-muted">Text as written on the portal, in Czech. The provider supplies no photographs.</p>
        </div>
      </Panel>
      <div className="space-y-3 xl:col-span-5">
        <Panel title="Original listings" subtitle="Every portal advertising this property">
          {o.portal_links.length === 0 ? <p className="p-3 text-[12px] text-muted">No portal links returned.</p> : (
            <ul className="divide-y divide-line text-[12px]">
              {o.portal_links.map((p, i) => (
                <li key={`${p.site_id}-${i}`} className="flex items-center justify-between gap-2 px-3 py-1.5">
                  <span><span className="font-medium text-ink">{p.site_id}</span> <span className="text-muted">· since {fmtDate(p.first_seen_at)} · {p.is_live ? "live" : "ended"}</span></span>
                  {p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent">Open <ExternalLink className="size-3" /></a>
                    : <span className="text-muted">no link</span>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Asking-price history" subtitle="One series per portal, as recorded by the provider" actions={<CategoryTag cat={o.offer_type === "rent" ? "asking_rent" : "asking_sale"} />}>
          {history.some((h) => h.points.length > 1) ? (
            <TimeChart series={history} format={fmtP} height={180} step ariaLabel="Asking price history by portal" />
          ) : history.length ? (
            <ul className="p-3 text-[12px]">{o.price_history.flatMap((h) => h.points.map((p) => (
              <li key={`${h.site_id}${p.at}`} className="flex justify-between"><span className="text-muted">{h.site_id} · {fmtDate(p.at)}</span><span className="num">{fmtCzk(p.price)}</span></li>)))}
            </ul>
          ) : <p className="p-3 text-[12px] text-muted">No price changes recorded.</p>}
          <ChartMeta items={[["Definition", "Advertised price on each portal over time; not a transaction price"], ["Units", o.offer_type === "rent" ? "CZK a month" : "CZK"],
            ["Scope", "This property"], ["Source", "Realitní pes, from the portals' listings"]]} />
        </Panel>
      </div>
    </div>
  );
}
