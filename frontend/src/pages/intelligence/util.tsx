import clsx from "clsx";
import type { NewsSource, PubPrecision, Story } from "@/lib/types";

/** Times are stored in UTC and shown in the viewer's own time zone. */
const LOCAL = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
const LOCAL_DAY = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

const utc = (iso: string) => new Date(iso.endsWith("Z") ? iso : `${iso}Z`);

export function relative(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const mins = Math.round((now - utc(iso).getTime()) / 60000);
  if (mins < 2) return "moments ago";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function localTime(iso: string | null): string {
  return iso ? LOCAL.format(utc(iso)) : "";
}

/** Publication time as the source gives it: full time, day only, or unknown. Never invented. */
export function PubTime({ iso, precision, className }: { iso: string | null; precision: PubPrecision; className?: string }) {
  if (!iso || precision === "unknown") {
    return <span className={clsx("text-muted", className)} data-tip="The source gives no publication time; the item may not be new">Time unknown</span>;
  }
  if (precision === "date") {
    return <span className={clsx("num", className)} data-tip="The source gives the day only">{LOCAL_DAY.format(utc(iso))} · time not stated</span>;
  }
  return <time dateTime={iso} className={clsx("num", className)} data-tip={`${localTime(iso)} (your time zone)`}>{relative(iso)}</time>;
}

export const TIER: Record<Story["source_tier"], { label: string; tip: string }> = {
  primary: { label: "Primary", tip: "Official source: authoritative for its own announcement" },
  established: { label: "Established", tip: "Established financial or general newsroom" },
  specialist: { label: "Specialist", tip: "Specialist publication" },
  aggregator: { label: "Aggregator", tip: "Republishes others' reporting; not independent coverage" },
  unrated: { label: "Unrated", tip: "Publisher not in the reliability table" },
};

export function TierTag({ tier }: { tier: Story["source_tier"] }) {
  const t = TIER[tier] ?? TIER.unrated;
  return <span data-tip={t.tip} className={clsx("text-[11px]", tier === "primary" ? "text-ink-2" : "text-muted")}>{t.label}</span>;
}

/** A small, unalarming relevance meter: five steps, with the score breakdown in the tooltip. */
export function Relevance({ s }: { s: Story }) {
  const steps = Math.max(1, Math.min(5, Math.round(s.score / 20)));
  const tip = `Relevance ${s.score.toFixed(0)}/100 · ` + Object.entries(s.score_parts).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}`).join(" · ");
  return (
    <span className="inline-flex items-end gap-px" data-tip={tip} aria-label={`Relevance ${s.score.toFixed(0)} of 100`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden className={clsx("w-[3px] rounded-[1px]", i <= steps ? "bg-accent" : "bg-line-strong")} style={{ height: 4 + i * 2 }} />
      ))}
    </span>
  );
}

export const SOURCE_STATE: Record<NewsSource["state"], { label: string; tone: string }> = {
  current: { label: "Updated", tone: "bg-up" },
  delayed: { label: "Delayed", tone: "bg-warn" },
  cached: { label: "Showing cached results", tone: "bg-warn" },
  unavailable: { label: "Source unavailable", tone: "bg-down" },
  pending: { label: "Not fetched yet", tone: "bg-muted" },
  not_configured: { label: "Not configured", tone: "bg-muted" },
  simulated: { label: "Simulated", tone: "bg-muted" },
};

export function topicLabel(topics: Record<string, string>, t: string) {
  return topics[t] ?? t.replace(/_/g, " ");
}
