import clsx from "clsx";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronDown, Database, Minus, RefreshCw, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { MODE_HELP, MODE_LABEL, provenanceMode, sourceMode, type DataMode } from "@/lib/dataMode";
import { useMeta } from "@/lib/hooks";
import { ASSET_CLASS_LABEL, dir, fmtChange, fmtDate, fmtDateTime } from "@/lib/format";
import type { Provenance, QuoteType } from "@/lib/types";

export function Panel({
  title, actions, children, className, bodyClassName, tour, subtitle, ...rest
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  tour?: string;
  ref?: React.Ref<HTMLElement>;
} & Omit<HTMLAttributes<HTMLElement>, "title" | "className" | "children">) {
  return (
    <section {...rest} data-tour={tour} className={clsx("flex min-w-0 flex-col rounded-[8px] border border-line bg-panel", className)}>
      {(title || actions) && (
        <header className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-3 py-1.5">
          <div className="min-w-0 flex-1 basis-40">
            {title && <h2 className="truncate text-[11px] font-semibold tracking-[0.08em] text-ink-2 uppercase">{title}</h2>}
            {subtitle && <p className="truncate text-[12px] text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5">{actions}</div>}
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
      className={clsx("demo-hatch inline-flex items-center rounded-[4px] border border-demo/40 px-1.5 py-px text-[11px] font-semibold tracking-wider text-demo uppercase", className)}
    >
      {label}
      <span className="sr-only">: generated demonstration data, not real market data</span>
    </span>
  );
}

export function SourceBadge({ p, className }: { p: Provenance | null | undefined; className?: string }) {
  if (!p) return null;
  const mode = provenanceMode(p);
  const tip = [p.source_name, MODE_HELP[mode],
    p.update_frequency ? `Updates: ${p.update_frequency}` : null,
    p.as_of ? `Latest observation ${fmtDate(p.as_of)}` : null,
    p.retrieved_at ? `Retrieved ${fmtDateTime(p.retrieved_at)}` : null,
    p.stale && p.age_days != null ? `Stale: ${p.age_days} days old` : null,
    p.license_note].filter(Boolean).join(" · ");
  const rs = p.real_source;
  return (
    <span className={clsx("inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-muted", className)}>
      <span data-tip={tip} className="inline-flex max-w-full min-w-0 items-center gap-1.5">
        <Database aria-hidden className="size-3" />
        {mode === "simulated" ? <DemoTag /> : <ModeTag mode={mode} />}
        {p.stale && (
          <span role="status" className="rounded-[4px] border border-line-strong px-1.5 py-px text-[11px] font-semibold tracking-wider text-ink uppercase">
            Stale · {p.age_days}d
          </span>
        )}
        <span className="min-w-0 truncate">{p.source_name}{p.as_of ? ` · ${fmtDate(p.as_of)}` : ""}</span>
      </span>
      {rs && (
        <span role="status" data-tip={rs.error ? `${rs.source_name}: ${rs.error}` : `${rs.source_name} has not supplied data yet`}
          className="rounded-[4px] border border-down/50 px-1.5 py-px text-[11px] font-medium text-ink">
          {rs.status === "failed" ? `${rs.source_name.split(" - ")[0]} failed` : `Waiting for ${rs.source_name.split(" - ")[0]}`}
        </span>
      )}
    </span>
  );
}

/** Compact label for real data: says how fresh it is, never "live" unless it is real time. */
export function ModeTag({ mode, className }: { mode: DataMode; className?: string }) {
  if (mode === "simulated") return <DemoTag className={className} />;
  return (
    <span data-tip={MODE_HELP[mode]}
      className={clsx("inline-flex items-center rounded-[4px] border border-line-strong px-1.5 py-px text-[11px] font-semibold tracking-wider whitespace-nowrap text-ink-2 uppercase", className)}>
      {mode === "live" && <span aria-hidden className="mr-1 size-1.5 rounded-full bg-up" />}
      {MODE_LABEL[mode]}
    </span>
  );
}

/** Per-row data-mode marker resolved from the instrument's source id. */
export function RowSource({ sourceId, className }: { sourceId: string | null | undefined; className?: string }) {
  const { data } = useMeta();
  const m = sourceMode(data, sourceId);
  return <span className={clsx("inline-flex", className)}><SourceDot mode={m.mode} name={m.name} /></span>;
}

/** Tiny per-row marker for tables: hatched = simulated, solid = real. Full detail in the tooltip. */
export function SourceDot({ mode, name }: { mode: DataMode; name: string }) {
  return (
    <span data-tip={`${name} · ${MODE_LABEL[mode]}`} aria-label={`${MODE_LABEL[mode]} data from ${name}`} role="img"
      className={clsx("inline-block size-2 shrink-0 rounded-[2px] align-middle",
        mode === "simulated" ? "demo-hatch border border-line-strong" : "bg-ink-2")} />
  );
}

export function ClassTag({ cls }: { cls: string }) {
  return <span className="text-[11px] font-medium tracking-wide whitespace-nowrap text-muted uppercase">{ASSET_CLASS_LABEL[cls] ?? cls}</span>;
}

/** Shared look for text inputs: one height, border, surface and focus treatment everywhere. */
export const fieldClass =
  "h-7 rounded-[6px] border border-line bg-bg px-2 text-[12px] text-ink outline-none placeholder:text-muted focus:border-accent";

/** Native select styled as a field: keyboard and screen-reader behaviour come for free. */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={clsx("relative inline-flex", className)}>
      <select {...rest} className={clsx(fieldClass, "w-full cursor-pointer appearance-none pr-7 hover:border-line-strong")}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted" />
    </span>
  );
}

/**
 * A button that opens a small panel of secondary settings (columns, panels, display options).
 * Closes on Escape or an outside click and returns focus to the trigger.
 */
export function Popover({ label, icon, children, align = "right", width = "w-56" }: {
  label: string; icon?: ReactNode; children: ReactNode; align?: "left" | "right"; width?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button ref={trigger} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true">
        {icon}{label}<ChevronDown aria-hidden className={clsx("size-3 text-muted transition-transform", open && "rotate-180")} />
      </Button>
      {open && (
        <div className={clsx("bg-panel border border-line-strong shadow-xl absolute z-40 mt-1 rounded-[8px] p-1.5",
          align === "right" ? "right-0" : "left-0", width)}>
          {children}
        </div>
      )}
    </div>
  );
}

/** A labelled checkbox row for use inside a Popover. */
export function CheckItem({ label, checked, onChange, disabled, hint }: {
  label: string; checked: boolean; onChange: () => void; disabled?: boolean; hint?: string;
}) {
  return (
    <label className={clsx("flex cursor-pointer items-center gap-2 rounded-[4px] px-1.5 py-1 text-[13px] hover:bg-panel-3",
      disabled && "cursor-not-allowed opacity-50")}>
      <input type="checkbox" className="accent-[var(--color-accent)]" checked={checked} onChange={onChange} disabled={disabled} />
      <span className="flex-1">{label}</span>
      {hint && <span className="text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

/** Small uppercase heading for a group of options inside a Popover. */
export function MenuLabel({ children }: { children: ReactNode }) {
  return <p className="px-1.5 pt-1 pb-0.5 text-[11px] font-medium tracking-wider text-muted uppercase">{children}</p>;
}

type SegOption<T extends string> = { readonly value: T; readonly label: string; readonly disabled?: boolean };

/**
 * A single-choice segmented control (radio group) with a glass selection that glides between options.
 * The thumb is one element measured from the selected option, so any number of options and any label
 * widths work. Keyboard: Tab reaches the group at the selected option; arrows, Home and End move the
 * selection (the radio pattern). Motion is removed for reduced-motion users (index.css).
 */
export function Segmented<T extends string>({
  options, value, onChange, label, size = "sm", tour,
}: {
  options: readonly (T | SegOption<T>)[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "xs";
  tour?: string;
}) {
  const opts: SegOption<T>[] = (options as (T | SegOption<T>)[]).map((o) =>
    typeof o === "string" ? { value: o, label: o } : o);
  const group = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  const selectedIndex = opts.findIndex((o) => o.value === value);

  // Measure the selected option; re-measure when the group resizes (fonts loading, responsive layout).
  useLayoutEffect(() => {
    const el = group.current;
    if (!el) return;
    const measure = () => {
      const b = buttons.current.get(value);
      if (!b || !b.offsetWidth) { setThumb(null); return; }
      setThumb((t) => (t && t.x === b.offsetLeft && t.w === b.offsetWidth ? t : { x: b.offsetLeft, w: b.offsetWidth }));
    };
    measure();
    // when the options scroll (narrow layouts), keep the selected one in view; only this control scrolls
    const b = buttons.current.get(value);
    if (b && el.scrollWidth > el.clientWidth) {
      const left = b.offsetLeft - (el.clientWidth - b.offsetWidth) / 2;
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ left: Math.max(0, left), behavior: smooth ? "smooth" : "auto" });
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, opts.length]);
  // Slide only after the first placement, so the thumb never flies in from the edge on mount.
  useEffect(() => {
    if (thumb && !animate) {
      const id = requestAnimationFrame(() => setAnimate(true));
      return () => cancelAnimationFrame(id);
    }
  }, [thumb, animate]);

  const move = (from: number, step: number) => {
    for (let k = 1; k <= opts.length; k++) {
      const o = opts[(from + step * k + opts.length * k) % opts.length];
      if (!o.disabled) { onChange(o.value); buttons.current.get(o.value)?.focus(); return; }
    }
  };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const keys: Record<string, () => void> = {
      ArrowRight: () => move(i, 1), ArrowDown: () => move(i, 1), ArrowLeft: () => move(i, -1), ArrowUp: () => move(i, -1),
      Home: () => move(-1, 1), End: () => move(opts.length, -1),
    };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  };

  return (
    <div ref={group} role="radiogroup" aria-label={label} data-tour={tour} className="seg">
      <span aria-hidden className={clsx("seg-thumb", animate && "seg-thumb-animate")}
        style={thumb ? { width: thumb.w, transform: `translateX(${thumb.x}px)` } : { opacity: 0 }} />
      {opts.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => { if (el) buttons.current.set(o.value, el); else buttons.current.delete(o.value); }}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            tabIndex={on || (selectedIndex < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={clsx("seg-option", size === "sm" ? "px-2.5" : "px-2", on ? "text-ink" : "text-ink-2")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "ghost" | "subtle" | "danger"; size?: "sm" | "md"; ref?: React.Ref<HTMLButtonElement>;
};
export function Button({ variant = "subtle", size = "sm", className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-[6px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-[12px]" : "h-9 px-4 text-[13px]",
        variant === "primary" && "bg-accent text-accent-ink hover:brightness-110",
        variant === "subtle" && "border border-line-strong bg-panel-2 text-ink hover:bg-panel-3",
        variant === "ghost" && "text-ink-2 hover:bg-panel-2 hover:text-ink",
        variant === "danger" && "border border-down/40 text-down hover:bg-down/10",
        className,
      )}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx("animate-pulse rounded-[4px] bg-panel-2", className)} />;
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
      <dt className="flex items-center gap-1 text-[11px] font-medium tracking-wider text-muted uppercase">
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
        className={clsx("w-full rounded-[8px] border border-line-strong bg-panel-2 shadow-2xl", width)}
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
        className={clsx("inline-flex items-center gap-1 text-[11px] tracking-wider uppercase hover:text-ink",
          active ? "text-ink" : "text-muted")}
      >
        {label}
        <span aria-hidden className={clsx("text-[11px]", !active && "opacity-0")}>{order === "asc" ? "▲" : "▼"}</span>
      </button>
    </th>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="num rounded-[4px] border border-line-strong bg-panel-2 px-1 text-[11px] text-ink-2">{children}</kbd>;
}
