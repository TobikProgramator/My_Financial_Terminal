import clsx from "clsx";
import { CalendarClock, Landmark, TrendingUp } from "lucide-react";
import { Link } from "react-router-dom";
import { fmtDate, fmtNum, fmtPeriod } from "@/lib/format";
import type { CalendarEvent, Indicator } from "@/lib/types";
import { Sparkline } from "./charts/Sparkline";

/** Diverging background for a return cell: green/red by sign, alpha by magnitude vs. a horizon scale. */
export function heatStyle(v: number | null | undefined, scale: number): React.CSSProperties {
  if (v === null || v === undefined || !Number.isFinite(v)) return {};
  const a = Math.min(1, Math.abs(v) / scale) * 0.42;
  if (a < 0.02) return {};
  return { backgroundColor: v > 0 ? `rgb(38 194 129 / ${a})` : `rgb(240 82 94 / ${a})` };
}

export const HEAT_SCALE: Record<string, { price: number; yield: number }> = {
  "1D": { price: 0.02, yield: 10 },
  "1W": { price: 0.04, yield: 20 },
  "1M": { price: 0.08, yield: 35 },
  "3M": { price: 0.15, yield: 60 },
  YTD: { price: 0.25, yield: 80 },
  "1Y": { price: 0.3, yield: 100 },
  "3Y": { price: 0.6, yield: 200 },
};

export function ImportanceDots({ n }: { n: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`Importance ${n} of 3`} data-tip={["", "Low", "Medium", "High"][n] + " importance"}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={clsx("size-1.5 rounded-full", i <= n ? "bg-accent" : "bg-line-strong")} />
      ))}
    </span>
  );
}

export function KindIcon({ kind }: { kind: CalendarEvent["kind"] }) {
  const Icon = kind === "rate_decision" ? Landmark : kind === "earnings" ? TrendingUp : CalendarClock;
  const label = kind === "rate_decision" ? "Rate decision" : kind === "earnings" ? "Earnings" : "Data release";
  return <Icon aria-label={label} className="size-3.5 shrink-0 text-muted" />;
}

export function fmtEventValue(v: number | null, unit: string | null): string {
  if (v === null || v === undefined) return "—";
  if (unit === "k jobs") return `${fmtNum(v, 0)}k`;
  return `${fmtNum(v, 2)}${unit?.startsWith("%") ? "%" : ""}`;
}

export function IndicatorTile({ ind, onClick, active }: { ind: Indicator; onClick?: () => void; active?: boolean }) {
  const l = ind.latest;
  const chg = ind.change;
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] leading-tight text-ink-2">{ind.name}</span>
        <span className="text-[10px] font-semibold text-muted">{ind.region}</span>
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <div>
          <div className="num text-[17px] leading-none text-ink">{l ? fmtEventValue(l.value, ind.unit) : "—"}</div>
          <div className="mt-1 text-[10.5px] text-muted">
            {l ? (ind.frequency === "D" ? `since ${fmtDate(l.period)}` : fmtPeriod(l.period, ind.frequency)) : ""}
            {chg !== null && chg !== 0 && (
              <span className="num ml-1.5 text-ink-2">
                {chg > 0 ? "▲" : "▼"} {fmtNum(Math.abs(chg), ind.unit === "k jobs" ? 0 : 2)}
              </span>
            )}
          </div>
        </div>
        {ind.spark && <Sparkline values={ind.spark} width={64} height={22} color="#5b9cf5" />}
      </div>
    </>
  );
  const cls = clsx("block w-full p-2.5 text-left transition-colors", active ? "bg-panel-3" : "bg-panel hover:bg-panel-2");
  return onClick ? <button onClick={onClick} className={cls} aria-pressed={active}>{body}</button>
    : <Link to={`/calendar?indicator=${ind.id}`} className={cls}>{body}</Link>;
}
