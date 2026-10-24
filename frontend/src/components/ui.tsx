import clsx from "clsx";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Database, Minus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ASSET_CLASS_LABEL, dir, fmtChange, fmtDate } from "@/lib/format";
import type { Provenance, QuoteType } from "@/lib/types";

export function Panel({
  title, actions, children, className, bodyClassName, tour, subtitle, id,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  tour?: string;
  id?: string;
}) {
  return (
    <section id={id} data-tour={tour} className={clsx("flex min-w-0 flex-col border border-line bg-panel", className)}>
      {(title || actions) && (
        <header className="flex min-h-9 items-center justify-between gap-3 border-b border-line px-3 py-1.5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{title}</h2>}
            {subtitle && <p className="truncate text-[11px] text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={clsx("min-h-0 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}

export function Delta({
  value, quoteType = "price", className, digits = 2, icon = false,
}: { value: number | null | undefined; quoteType?: QuoteType; className?: string; digits?: number; icon?: boolean }) {
  const d = dir(value);
  const Icon = d === "up" ? ArrowUpRight : d === "down" ? ArrowDownRight : Minus;
  return (
    <span className={clsx("num inline-flex items-center gap-0.5 whitespace-nowrap",
      d === "up" && "text-up", d === "down" && "text-down", (d === "flat" || d === "none") && "text-flat", className)}>
      {icon && d !== "none" && <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />}
      {fmtChange(value, quoteType, digits)}
    </span>
  );
}

export function DemoTag({ className, label = "Simulated" }: { className?: string; label?: string }) {
  return (
    <span
      data-tip="Generated demonstration data - not real market data, news or statistics."
      className={clsx("demo-hatch inline-flex items-center rounded-[3px] border border-demo/40 px-1.5 py-px text-[10px] font-semibold tracking-wider text-demo uppercase", className)}
    >
      {label}
    </span>
  );
}

export function SourceBadge({ p, className }: { p: Provenance | null | undefined; className?: string }) {
  if (!p) return null;
  const tip = [p.source_name, p.freshness ? `Freshness: ${p.freshness.toUpperCase()}` : null,
    p.as_of ? `As of ${fmtDate(p.as_of)}` : null, p.license_note].filter(Boolean).join(" · ");
  return (
    <span data-tip={tip} className={clsx("inline-flex items-center gap-1.5 text-[11px] text-muted", className)}>
      <Database aria-hidden className="size-3" />
      {p.is_demo ? <DemoTag /> : (
        <span className="rounded-[3px] border border-live/40 px-1.5 py-px text-[10px] font-semibold tracking-wider text-live uppercase">
          {p.kind === "official" ? "Official" : "Live"} · {p.freshness?.toUpperCase()}
        </span>
      )}
      <span className="truncate">{p.source_name}{p.as_of ? ` · ${fmtDate(p.as_of)}` : ""}</span>
    </span>
  );
}

export function ClassTag({ cls }: { cls: string }) {
  return (
    <span className="inline-flex rounded-[3px] bg-panel-3 px-1.5 py-px text-[10px] font-medium tracking-wide text-ink-2 uppercase">
      {ASSET_CLASS_LABEL[cls] ?? cls}
    </span>
  );
}

export function Segmented<T extends string>({
  options, value, onChange, label, size = "sm", tour,
}: {
  options: readonly T[] | { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "xs";
  tour?: string;
}) {
  const opts = (options as (T | { value: T; label: string })[]).map((o) =>
    typeof o === "string" ? { value: o, label: o } : o);
  return (
    <div role="radiogroup" aria-label={label} data-tour={tour} className="inline-flex rounded-[4px] border border-line bg-bg p-0.5">
      {opts.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "num rounded-[3px] font-medium transition-colors",
            size === "sm" ? "px-2 py-0.5 text-[11.5px]" : "px-1.5 py-px text-[10.5px]",
            o.value === value ? "bg-panel-3 text-ink shadow-[inset_0_-1px_0_var(--color-accent)]" : "text-muted hover:text-ink-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "subtle" | "danger"; size?: "sm" | "md" };
export function Button({ variant = "subtle", size = "sm", className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-[4px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-9 px-4 text-[13px]",
        variant === "primary" && "bg-accent text-accent-ink hover:bg-[#f5b85a]",
        variant === "subtle" && "border border-line-strong bg-panel-2 text-ink hover:bg-panel-3",
        variant === "ghost" && "text-ink-2 hover:bg-panel-2 hover:text-ink",
        variant === "danger" && "border border-down/40 text-down hover:bg-down/10",
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("animate-pulse rounded-[3px] bg-panel-2", className)} />;
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-3" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-5 w-full" />)}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className={clsx("flex flex-col items-center justify-center gap-2 text-center", compact ? "p-4" : "p-10")}>
      <AlertTriangle aria-hidden className="size-5 text-warn" />
      <p className="max-w-md text-[13px] text-ink-2">{msg}</p>
      {onRetry && <Button onClick={onRetry}><RefreshCw className="size-3.5" />Retry</Button>}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-8 text-center">
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {children && <div className="max-w-sm text-[12px] text-muted">{children}</div>}
      {action}
    </div>
  );
}

export function Stat({ label, value, sub, tip }: { label: string; value: ReactNode; sub?: ReactNode; tip?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-[10.5px] font-medium tracking-wider text-muted uppercase">
        <span data-tip={tip} className={clsx(tip && "cursor-help border-b border-dotted border-muted/60")}>{label}</span>
      </dt>
      <dd className="num mt-0.5 truncate text-[13px] text-ink">{value}</dd>
      {sub && <dd className="mt-0.5 truncate text-[11px] text-muted">{sub}</dd>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, width = "max-w-lg" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; width?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input,button,textarea,select")?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/60 p-4 pt-[12vh]" onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={clsx("w-full border border-line-strong bg-panel shadow-2xl", width)}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="rounded p-1 text-muted hover:bg-panel-2 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function SortHeader({ label, k, sort, order, onSort, align = "right", tip }: {
  label: string; k: string; sort: string; order: "asc" | "desc"; onSort: (k: string) => void;
  align?: "left" | "right"; tip?: string;
}) {
  const active = sort === k;
  return (
    <th
      scope="col"
      aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}
      className={clsx("px-2 py-1.5 font-medium whitespace-nowrap", align === "right" ? "text-right" : "text-left")}
    >
      <button
        onClick={() => onSort(k)}
        data-tip={tip}
        data-tip-pos="bottom"
        className={clsx("inline-flex items-center gap-1 text-[10.5px] tracking-wider uppercase hover:text-ink",
          active ? "text-ink" : "text-muted")}
      >
        {label}
        <span aria-hidden className={clsx("text-[9px]", !active && "opacity-0")}>{order === "asc" ? "▲" : "▼"}</span>
      </button>
    </th>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="num rounded-[3px] border border-line-strong bg-panel-2 px-1 text-[10px] text-ink-2">{children}</kbd>;
}
