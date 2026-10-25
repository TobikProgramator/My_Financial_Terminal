import clsx from "clsx";
import { Database, PlugZap } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button, fieldClass, Select } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { useListingProvider, useTestListingProvider } from "@/lib/hooks";
import type { Listing, ListingFreshness, ListingQuery } from "@/lib/types";

export const OFFER_TYPES = [{ value: "sale", label: "Sale" }, { value: "rent", label: "Rent" }, { value: "auction", label: "Auction" }];
export const PROPERTY_TYPES = [
  { value: "apartment", label: "Flat" }, { value: "house", label: "House" }, { value: "land", label: "Land" },
  { value: "commercial", label: "Commercial" }, { value: "other", label: "Other" },
];
export const ARRANGEMENTS = ["1+kk", "1+1", "2+kk", "2+1", "3+kk", "3+1", "4+kk", "4+1", "5+kk", "5+1", "6++", "other"];
export const BUILDING_TYPES: Record<string, string> = {
  brick: "Brick", panel: "Panel", wood: "Wood", eco: "Low-energy", skeleton: "Skeleton", mix: "Mixed", assemble: "Prefabricated", stone: "Stone",
};
export const PROPERTY_STATES: Record<string, string> = {
  very_good: "Very good", good: "Good", bad: "Poor", in_construction: "Under construction", in_planning: "Planned",
  newly_constructed: "New build", development_project: "Development project", before_renovation: "Before renovation",
  after_renovation: "After renovation", for_demolition: "For demolition",
};
export const OWNERSHIP: Record<string, string> = {
  private: "Personal (osobní)", communal: "Cooperative (družstevní)", local: "Municipal", state: "State", other: "Other",
};
const TYPE_LABEL = Object.fromEntries(PROPERTY_TYPES.map((t) => [t.value, t.label]));
const OFFER_LABEL = Object.fromEntries(OFFER_TYPES.map((t) => [t.value, t.label]));
export const typeLabel = (t: string | null) => (t ? TYPE_LABEL[t] ?? t : null);
export const offerLabel = (t: string | null) => (t ? OFFER_LABEL[t] ?? t : null);
export const FEATURE_LABEL: Record<string, string> = {
  garden: "Garden", storage: "Storage", balcony: "Balcony", loggia: "Loggia", terrace: "Terrace", garage: "Garage",
  elevator: "Lift", parking: "Parking", barrierFree: "Barrier-free", swimmingPool: "Pool",
};

/** Places searched by address (geocoded by the provider) with a radius that covers the city. */
export const PLACES = [
  { label: "Praha", address: "Praha", radius: 10000 }, { label: "Brno", address: "Brno", radius: 8000 },
  { label: "Ostrava", address: "Ostrava", radius: 8000 }, { label: "Plzeň", address: "Plzeň", radius: 6000 },
  { label: "Olomouc", address: "Olomouc", radius: 5000 }, { label: "Liberec", address: "Liberec", radius: 5000 },
  { label: "České Budějovice", address: "České Budějovice", radius: 5000 },
  { label: "Hradec Králové", address: "Hradec Králové", radius: 5000 },
];
export const RADII = [1000, 2000, 5000, 10000, 20000, 50000];

export const DEFAULT_QUERY: ListingQuery = { address: "Praha", radiusMeters: "10000", offerType: "sale", type: "apartment",
                                            sort: "-firstSeenAt", limit: "25" };

export function fmtLocation(l: Pick<Listing, "city" | "district" | "neighborhood" | "street">): string {
  const parts = [l.street, l.neighborhood, l.city ?? l.district].filter(Boolean);
  return parts.length ? [...new Set(parts)].join(", ") : "—";
}

export function describeQuery(q: ListingQuery): string {
  const where = q.district ? q.district : q.neighborhood ? q.neighborhood
    : q.address ? `${q.address}${q.radiusMeters ? ` (${Number(q.radiusMeters) / 1000} km)` : ""}` : "Czechia";
  const parts = [offerLabel(q.offerType ?? null), q.type ? `${typeLabel(q.type)}s` : null, q.arrangement,
    q.priceMin || q.priceMax ? `${q.priceMin ? fmtInt(Number(q.priceMin)) : "0"}–${q.priceMax ? fmtInt(Number(q.priceMax)) : "∞"} CZK` : null,
    q.livingAreaMin || q.livingAreaMax ? `${q.livingAreaMin ?? 0}–${q.livingAreaMax ?? "∞"} m²` : null, where];
  return parts.filter(Boolean).join(" · ");
}

/** Price per m² wording depends on the offer: CZK/m² for a sale, CZK/m² a month for a rent. */
export const ppm2Unit = (offerType: string | null | undefined) => (offerType === "rent" ? "CZK/m²/mo" : "CZK/m²");

/* ---------------------------------------------------------------- provenance */

const STATE_STYLE: Record<string, string> = {
  current: "border-up/40 text-ink", cached: "border-line-strong text-ink-2", stale: "border-warn/60 text-ink",
  unavailable: "border-down/50 text-ink",
};
const STATE_HELP: Record<string, string> = {
  current: "Retrieved from the provider for this request.",
  cached: "A previously retrieved result, reused to save the provider quota.",
  stale: "A previously retrieved result older than the freshness threshold.",
  unavailable: "The provider cannot supply this data right now.",
};

export function StateTag({ state, className }: { state: "current" | "cached" | "stale" | "unavailable"; className?: string }) {
  return (
    <span data-tip={STATE_HELP[state]}
      className={clsx("inline-flex items-center rounded-[4px] border px-1.5 py-px text-[11px] font-semibold tracking-wider uppercase", STATE_STYLE[state], className)}>
      {state}
    </span>
  );
}

/** Source line for listing data: provider, state, retrieval time, and any warning that kept it from refreshing. */
export function ListingSource({ f, className }: { f: ListingFreshness; className?: string }) {
  return (
    <span className={clsx("inline-flex flex-wrap items-center gap-1.5 text-[11px] text-muted", className)}>
      <Database aria-hidden className="size-3" />
      <StateTag state={f.state} />
      <span>{f.provider} · asking prices · retrieved {fmtDateTime(f.retrieved_at)}</span>
      {f.warning && <span role="status" className="text-ink-2">· not refreshed: {f.warning.message}</span>}
    </span>
  );
}

/** Data categories kept apart across the module. */
export const CATEGORY: Record<string, { label: string; tip: string }> = {
  transactions: { label: "Transactions", tip: "Completed purchases (land registry), official statistics" },
  asking_sale: { label: "Asking · sale", tip: "Advertised sale prices from listings; not what buyers paid" },
  asking_rent: { label: "Asking · rent", tip: "Advertised monthly rents from listings; not signed leases" },
  index: { label: "Official index", tip: "Official price index, 2015 = 100" },
  official_rate: { label: "Official rate", tip: "Official interest-rate statistic" },
  official_lending: { label: "Official lending", tip: "Official ČNB statistic of new loans (volumes), not listing data" },
  calculated: { label: "Calculated", tip: "Derived here from the inputs shown" },
  assumption: { label: "Assumption", tip: "Entered or editable by you" },
};
export function CategoryTag({ cat, className }: { cat: keyof typeof CATEGORY; className?: string }) {
  const c = CATEGORY[cat];
  return (
    <span data-tip={c.tip} className={clsx("inline-flex items-center rounded-[4px] border border-line px-1.5 py-px text-[11px] whitespace-nowrap text-ink-2", className)}>
      {c.label}
    </span>
  );
}

/** Definition, units, geographic scope, source and date range under every chart. */
export function ChartMeta({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 border-t border-line px-3 py-2 text-[11px] sm:grid-cols-[auto_1fr]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="text-ink-2">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------------------------------------------------------- errors */

const ERROR_HELP: Record<string, string> = {
  not_configured: "Add REALITNI_PES_API_TOKEN to backend/.env and restart the API. The token stays on the server.",
  unauthorized: "Create a new token in your Realitní pes account settings and update backend/.env.",
  quota_exceeded: "No more listing requests this month. Cached searches stay available.",
  reserve_reached: "The last request of the month is kept in reserve. Cached searches stay available.",
  query_timeout: "Narrow the search: a smaller radius, a district, or more filters.",
  invalid_query: "Correct the highlighted filters.",
  invalid_request: "Correct the filters and search again.",
  timeout: "Try again in a minute.",
  network: "Check the connection and try again.",
  provider_error: "The provider has a problem; try again later.",
  malformed: "The provider's response changed shape; the data was not used.",
};

export function ListingError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  const help = e?.code ? ERROR_HELP[e.code] : undefined;
  const retryable = !e?.code || ["timeout", "network", "provider_error", "query_timeout"].includes(e.code);
  return (
    <div role="alert" className="flex flex-col items-center gap-2 p-8 text-center">
      <StateTag state="unavailable" />
      <p className="max-w-lg text-[13px] text-ink">{msg}</p>
      {help && <p className="max-w-lg text-[12px] text-muted">{help}</p>}
      {onRetry && retryable && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/* ---------------------------------------------------------------- provider status */

const CONNECTION: Record<string, { label: string; tone: string }> = {
  ok: { label: "Connected", tone: "bg-up" }, unknown: { label: "Not checked yet", tone: "bg-muted" },
  not_configured: { label: "Not configured", tone: "bg-muted" }, unauthorized: { label: "Token rejected", tone: "bg-down" },
  quota_exceeded: { label: "Quota used up", tone: "bg-down" }, unavailable: { label: "Provider unavailable", tone: "bg-down" },
  malformed: { label: "Unexpected response", tone: "bg-down" },
};

/** Connection, last sync and quota as last observed (the status call itself costs no quota). */
export function ProviderBar() {
  const { data } = useListingProvider();
  const test = useTestListingProvider();
  if (!data) return null;
  const c = CONNECTION[data.state] ?? CONNECTION.unknown;
  const q = data.quota;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[6px] border border-line bg-panel px-3 py-2 text-[12px]">
      <span className="inline-flex items-center gap-1.5 font-medium text-ink">
        <span aria-hidden className={clsx("size-1.5 rounded-full", c.tone)} />Listings: {data.name} · {c.label}
      </span>
      <span className="text-muted">Last sync <span className="num text-ink-2">{data.last_success_at ? fmtDateTime(data.last_success_at) : "never"}</span></span>
      <span className="text-muted" data-tip={q.observed_at ? `As reported by the provider at ${fmtDateTime(q.observed_at)}` : "The provider has not reported the quota yet"}>
        Quota left <span className="num text-ink-2">{q.remaining !== null ? `${fmtInt(q.remaining)}${q.limit !== null ? ` of ${fmtInt(q.limit)}` : ""}` : "Unavailable"}</span>
        {q.resets_at && <> · resets {fmtDate(q.resets_at)}</>}
      </span>
      <span className="text-muted">Requests by this app this month <span className="num text-ink-2">{data.requests_this_month}</span></span>
      {data.plan && <span className="text-muted">Plan <span className="text-ink-2">{data.plan.name}</span></span>}
      <span className="ml-auto flex items-center gap-2">
        {data.state !== "ok" && data.last_error && <span className="max-w-md truncate text-ink-2" data-tip={data.last_error}>{data.last_error}</span>}
        {data.configured && (
          <Button size="sm" variant="ghost" disabled={test.isPending} onClick={() => test.mutate()}
            data-tip="Calls GET /v1/me: uses one request of the monthly quota (at most once every 10 minutes)">
            <PlugZap className="size-3.5" />{test.isPending ? "Testing…" : "Test connection"}
          </Button>
        )}
      </span>
      {test.data?.note && <p role="status" className="w-full text-[11px] text-muted">{test.data.note}</p>}
      {!data.configured && (
        <p className="w-full text-[11px] text-muted">Listing search needs a Realitní pes API token in <code>backend/.env</code> (REALITNI_PES_API_TOKEN). Official statistics work without it.</p>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- filter form */

const num = (v: string) => v.replace(/[^\d.]/g, "");

export function ListingFilters({ initial, onSubmit, submitLabel = "Search", compact = false, lockOffer, busy }: {
  initial: ListingQuery; onSubmit: (q: ListingQuery) => void; submitLabel?: string; compact?: boolean;
  lockOffer?: boolean; busy?: boolean;
}) {
  const [f, setF] = useState<ListingQuery>(initial);
  const [mode, setMode] = useState<"place" | "district">(initial.district ? "district" : "place");
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q: ListingQuery = {};
    for (const [k, v] of Object.entries(f)) if (v !== "" && v !== undefined) q[k] = String(v).trim();
    if (mode === "place") delete q.district; else { delete q.address; delete q.radiusMeters; }
    if (q.type !== "apartment") delete q.arrangement;
    onSubmit(q);
  };
  const label = "flex flex-col gap-1 text-[11px] font-medium tracking-wider text-muted uppercase";
  return (
    <form onSubmit={submit} className="space-y-3 p-3" aria-label="Listing filters">
      <div className="flex flex-wrap items-end gap-3">
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[11px] font-medium tracking-wider text-muted uppercase">Location</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            <Select aria-label="Location type" value={mode} onChange={(e) => setMode(e.target.value as "place" | "district")} className="w-32">
              <option value="place">Around a place</option>
              <option value="district">District (exact)</option>
            </Select>
            {mode === "place" ? (
              <>
                <input aria-label="Place or address" list="re-places" className={clsx(fieldClass, "w-48")} value={f.address ?? ""}
                  placeholder="e.g. Praha 3, Brno" onChange={(e) => {
                    const p = PLACES.find((x) => x.address === e.target.value);
                    setF((prev) => ({ ...prev, address: e.target.value, ...(p ? { radiusMeters: String(p.radius) } : {}) }));
                  }} />
                <datalist id="re-places">{PLACES.map((p) => <option key={p.label} value={p.address} />)}</datalist>
                <Select aria-label="Radius" value={f.radiusMeters ?? "2000"} onChange={(e) => set("radiusMeters", e.target.value)} className="w-24">
                  {RADII.map((r) => <option key={r} value={r}>{r / 1000} km</option>)}
                </Select>
              </>
            ) : (
              <input aria-label="District, exactly as written" className={clsx(fieldClass, "w-48")} value={f.district ?? ""}
                placeholder="e.g. Praha 5, Brno-město" onChange={(e) => set("district", e.target.value)} />
            )}
          </div>
        </fieldset>
        {!lockOffer && (
          <label className={label}>Offer
            <Select value={f.offerType ?? ""} onChange={(e) => set("offerType", e.target.value)} className="w-28">
              {OFFER_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </label>
        )}
        <label className={label}>Property
          <Select value={f.type ?? ""} onChange={(e) => set("type", e.target.value)} className="w-32">
            <option value="">Any</option>
            {PROPERTY_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </label>
        {f.type === "apartment" && (
          <label className={label}>Layout
            <Select value={f.arrangement ?? ""} onChange={(e) => set("arrangement", e.target.value)} className="w-24">
              <option value="">Any</option>
              {ARRANGEMENTS.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
          </label>
        )}
        {!compact && (
          <>
            <label className={label}>{f.offerType === "rent" ? "Rent / month (CZK)" : "Price (CZK)"}
              <span className="flex items-center gap-1">
                <input inputMode="numeric" aria-label="Minimum price" className={clsx(fieldClass, "w-28")} placeholder="min" value={f.priceMin ?? ""} onChange={(e) => set("priceMin", num(e.target.value))} />
                <span aria-hidden className="text-muted">–</span>
                <input inputMode="numeric" aria-label="Maximum price" className={clsx(fieldClass, "w-28")} placeholder="max" value={f.priceMax ?? ""} onChange={(e) => set("priceMax", num(e.target.value))} />
              </span>
            </label>
            <label className={label}>Floor area (m²)
              <span className="flex items-center gap-1">
                <input inputMode="numeric" aria-label="Minimum floor area" className={clsx(fieldClass, "w-16")} placeholder="min" value={f.livingAreaMin ?? ""} onChange={(e) => set("livingAreaMin", num(e.target.value))} />
                <span aria-hidden className="text-muted">–</span>
                <input inputMode="numeric" aria-label="Maximum floor area" className={clsx(fieldClass, "w-16")} placeholder="max" value={f.livingAreaMax ?? ""} onChange={(e) => set("livingAreaMax", num(e.target.value))} />
              </span>
            </label>
          </>
        )}
      </div>
      {!compact && (
        <div className="flex flex-wrap items-end gap-3">
          <label className={label}>Building
            <Select value={f.buildingType ?? ""} onChange={(e) => set("buildingType", e.target.value)} className="w-32">
              <option value="">Any</option>
              {Object.entries(BUILDING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </label>
          <label className={label}>Condition
            <Select value={f.propertyState ?? ""} onChange={(e) => set("propertyState", e.target.value)} className="w-40">
              <option value="">Any</option>
              {Object.entries(PROPERTY_STATES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </label>
          <label className={label}>Ownership
            <Select value={f.ownership ?? ""} onChange={(e) => set("ownership", e.target.value)} className="w-44">
              <option value="">Any</option>
              {Object.entries(OWNERSHIP).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </label>
          <label className={label}>Floor
            <span className="flex items-center gap-1">
              <input inputMode="numeric" aria-label="Lowest floor" className={clsx(fieldClass, "w-14")} placeholder="min" value={f.floorMin ?? ""} onChange={(e) => set("floorMin", e.target.value.replace(/[^\d-]/g, ""))} />
              <span aria-hidden className="text-muted">–</span>
              <input inputMode="numeric" aria-label="Highest floor" className={clsx(fieldClass, "w-14")} placeholder="max" value={f.floorMax ?? ""} onChange={(e) => set("floorMax", e.target.value.replace(/[^\d-]/g, ""))} />
            </span>
          </label>
          <label className={label}>Order
            <Select value={f.sort ?? "-firstSeenAt"} onChange={(e) => set("sort", e.target.value)} className="w-40">
              <option value="-firstSeenAt">Newest listed</option>
              <option value="-lastChangedAt">Recently changed</option>
            </Select>
          </label>
          <label className={label}>Per page
            <Select value={f.limit ?? "25"} onChange={(e) => set("limit", e.target.value)} className="w-20">
              <option value="25">25</option>
              <option value="50">50</option>
            </Select>
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Searching…" : submitLabel}</Button>
        <p className="text-[11px] text-muted">An identical search within 24 h is answered from the cache. A new search uses one request of the monthly quota{lockOffer ? " per offer type" : ""}.</p>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- distribution */

/** Histogram of the retrieved sample (one hue, labelled axes). */
export function Histogram({ values, fmt, label, bins = 12 }: { values: number[]; fmt: (v: number) => string; label: string; bins?: number }) {
  if (values.length < 5) return <p className="px-3 py-6 text-center text-[12px] text-muted">Too few listings with this value to show a distribution ({values.length}).</p>;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const w = (hi - lo) / bins || 1;
  const counts = Array.from({ length: bins }, () => 0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
  const max = Math.max(...counts);
  return (
    <figure className="px-3 pt-2 pb-1" aria-label={label}>
      <div className="flex h-28 items-end gap-px" role="img" aria-label={`${label}: ${values.length} listings from ${fmt(lo)} to ${fmt(hi)}`}>
        {counts.map((c, i) => (
          <div key={i} className="group relative flex-1" style={{ height: `${(c / max) * 100}%` }}
            data-tip={`${fmt(lo + i * w)} – ${fmt(lo + (i + 1) * w)}: ${c} listing${c === 1 ? "" : "s"}`}>
            <div className={clsx("h-full rounded-t-[2px]", c ? "bg-accent/70 group-hover:bg-accent" : "")} />
          </div>
        ))}
      </div>
      <figcaption className="num mt-1 flex justify-between text-[11px] text-muted">
        <span>{fmt(lo)}</span><span>{values.length} listings</span><span>{fmt(hi)}</span>
      </figcaption>
    </figure>
  );
}
