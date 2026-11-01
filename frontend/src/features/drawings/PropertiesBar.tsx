import clsx from "clsx";
import { Copy, Eye, EyeOff, Lock, LockOpen, PenLine, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { EmojiPicker } from "./Toolbar";
import { MOD_LABEL } from "./keys";
import { INK_SWATCH } from "./layer";
import { propsFor, SWATCHES, TOOLS, type Dash, type Drawing, type DrawingStyle } from "./model";

const btn = "grid size-7 shrink-0 place-items-center rounded-[6px] text-ink-2 transition-colors hover:bg-panel-3/70 hover:text-ink disabled:pointer-events-none disabled:opacity-40";
const selectCls = "h-7 rounded-[6px] border border-transparent bg-transparent px-1.5 text-[12px] text-ink-2 hover:bg-panel-3/70 hover:text-ink focus:border-accent/60 focus:outline-none";

function Pop({ label, trigger, children }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      btnRef.current?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("pointerdown", onDown, true); window.removeEventListener("keydown", onKey, true); };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button ref={btnRef} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={label} data-tip={open ? undefined : label} className={clsx(btn, open && "bg-panel-3/70 text-ink")}>
        {trigger}
      </button>
      {open && (
        <div role="dialog" aria-label={label} className="glass absolute bottom-full left-1/2 z-30 mb-2 w-max -translate-x-1/2 rounded-[8px] p-1.5">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const DASHES: { id: Dash; label: string }[] = [
  { id: "solid", label: "Solid" }, { id: "dashed", label: "Dashed" }, { id: "dotted", label: "Dotted" },
];

function DashGlyph({ dash, width = 2 }: { dash: Dash; width?: number }) {
  return (
    <svg aria-hidden width="18" height="10" viewBox="0 0 18 10">
      <line x1="1" y1="5" x2="17" y2="5" stroke="currentColor" strokeWidth={width} strokeLinecap="round"
        strokeDasharray={dash === "dashed" ? "5 3" : dash === "dotted" ? "0.1 3.5" : undefined} />
    </svg>
  );
}

/** Contextual controls for the selected drawing; only the properties that apply to its type. */
export function PropertiesBar({ drawing, onStyle, onPatch, onEditText, onDuplicate, onDelete }: {
  drawing: Drawing;
  onStyle: (patch: Partial<DrawingStyle>) => void;
  onPatch: (patch: Partial<Pick<Drawing, "visible" | "locked" | "emoji">>) => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const p = propsFor(drawing.type);
  const s = drawing.style;
  const locked = drawing.locked;
  return (
    <div role="toolbar" aria-label={`${TOOLS[drawing.type].label} properties`}
      className="glass pointer-events-auto flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-0.5 rounded-[10px] p-1">
      <span className="px-1.5 text-[12px] whitespace-nowrap text-muted">{TOOLS[drawing.type].label}</span>
      <div aria-hidden className="mx-0.5 h-4 w-px bg-line" />
      <fieldset disabled={locked} className="contents">
        <Pop label="Colour" trigger={<span className="size-3.5 rounded-full ring-1 ring-white/20" style={{ background: s.color.toLowerCase() === INK_SWATCH ? "var(--color-ink)" : s.color }} />}>
          {(close) => (
            <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Colour">
              {SWATCHES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={s.color.toLowerCase() === c}
                  aria-label={c === INK_SWATCH ? "Text colour (follows theme)" : c} onClick={() => { onStyle({ color: c }); close(); }}
                  className={clsx("grid size-7 place-items-center rounded-[6px] hover:bg-panel-3/70", s.color.toLowerCase() === c && "bg-panel-3")}>
                  <span className={clsx("size-4 rounded-full", s.color.toLowerCase() === c && "ring-2 ring-accent ring-offset-1 ring-offset-transparent")}
                    style={{ background: c === INK_SWATCH ? "var(--color-ink)" : c }} />
                </button>
              ))}
            </div>
          )}
        </Pop>
        {p.stroke && (
          <>
            <label className="sr-only" htmlFor={`w-${drawing.id}`}>Line width</label>
            <select id={`w-${drawing.id}`} value={s.width} onChange={(e) => onStyle({ width: Number(e.target.value) as DrawingStyle["width"] })}
              className={clsx(selectCls, "num")} data-tip="Line width">
              {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
            </select>
            <Pop label="Line style" trigger={<DashGlyph dash={s.dash} />}>
              {(close) => (
                <div className="flex flex-col" role="radiogroup" aria-label="Line style">
                  {DASHES.map((d) => (
                    <button key={d.id} type="button" role="radio" aria-checked={s.dash === d.id} onClick={() => { onStyle({ dash: d.id }); close(); }}
                      className={clsx("flex items-center gap-2 rounded-[6px] px-2 py-1.5 text-[12px] whitespace-nowrap",
                        s.dash === d.id ? "bg-accent/15 text-ink" : "text-ink-2 hover:bg-panel-3/70 hover:text-ink")}>
                      <DashGlyph dash={d.id} />{d.label}
                    </button>
                  ))}
                </div>
              )}
            </Pop>
          </>
        )}
        {p.fill && (
          <>
            <label className="sr-only" htmlFor={`f-${drawing.id}`}>Fill opacity</label>
            <select id={`f-${drawing.id}`} value={s.fill} onChange={(e) => onStyle({ fill: Number(e.target.value) })}
              className={clsx(selectCls, "num")} data-tip="Fill opacity">
              {[...new Set([0, 0.08, 0.15, 0.25, 0.4, s.fill])].sort((a, b) => a - b).map((f) => (
                <option key={f} value={f}>{f === 0 ? "No fill" : `${Math.round(f * 100)}% fill`}</option>
              ))}
            </select>
          </>
        )}
        {p.fontSize && (
          <>
            <label className="sr-only" htmlFor={`s-${drawing.id}`}>{drawing.type === "emoji" ? "Marker size" : "Font size"}</label>
            <select id={`s-${drawing.id}`} value={s.font_size} onChange={(e) => onStyle({ font_size: Number(e.target.value) })}
              className={clsx(selectCls, "num")} data-tip={drawing.type === "emoji" ? "Marker size" : "Font size"}>
              {(drawing.type === "emoji" ? [16, 22, 28, 32] : [11, 13, 15, 18, 22]).concat([s.font_size])
                .filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b)
                .map((v) => <option key={v} value={v}>{v}px</option>)}
            </select>
          </>
        )}
        {p.text && (
          <button type="button" onClick={onEditText} aria-label="Edit text" data-tip="Edit text (double-click)" className={btn}>
            <PenLine className="size-3.5" />
          </button>
        )}
        {p.emoji && (
          <Pop label="Change marker" trigger={<span className="emoji text-[15px] leading-none">{drawing.emoji}</span>}>
            {(close) => <div className="w-64" role="menu" aria-label="Markers"><EmojiPicker value={drawing.emoji} onPick={(e) => { onPatch({ emoji: e }); close(); }} /></div>}
          </Pop>
        )}
      </fieldset>
      <div aria-hidden className="mx-0.5 h-4 w-px bg-line" />
      <button type="button" onClick={() => onPatch({ visible: !drawing.visible })} aria-pressed={!drawing.visible}
        aria-label={drawing.visible ? "Hide drawing" : "Show drawing"} data-tip={drawing.visible ? "Hide" : "Show"} className={btn}>
        {drawing.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
      </button>
      <button type="button" onClick={() => onPatch({ locked: !locked })} aria-pressed={locked}
        aria-label={locked ? "Unlock drawing" : "Lock drawing"} data-tip={locked ? "Unlock" : "Lock in place"}
        className={clsx(btn, locked && "bg-panel-3/70 text-ink")}>
        {locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
      </button>
      <button type="button" onClick={onDuplicate} aria-label="Duplicate drawing" data-tip={`Duplicate (${MOD_LABEL} D)`} className={btn}>
        <Copy className="size-3.5" />
      </button>
      <button type="button" onClick={onDelete} disabled={locked} aria-label="Delete drawing" data-tip={locked ? "Unlock to delete" : "Delete (Del)"}
        className={clsx(btn, "hover:bg-down/15 hover:text-down")}>
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );
}
