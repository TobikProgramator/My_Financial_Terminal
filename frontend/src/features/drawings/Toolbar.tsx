import clsx from "clsx";
import {
  ChevronRight, Eye, EyeOff, Layers, Lock, LockOpen, Redo2, RotateCcw, Search, Trash2, Undo2, ZoomIn, ZoomOut,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { EMOJI_GROUPS, ALL_EMOJI } from "./emoji";
import { TOOL_ICONS } from "./icons";
import { TOOL_GROUPS, TOOLS, type CursorTool, type Drawing, type DrawingType, type Tool } from "./model";
import type { ChartDrawings } from "./useChartDrawings";
import { MOD_LABEL, shortcutLabel } from "./keys";

const CURSORS: { id: CursorTool; label: string; hint: string }[] = [
  { id: "crosshair", label: "Crosshair", hint: "Select drawings; drag empty space to pan" },
  { id: "pointer", label: "Pointer", hint: "Select and move drawings without the crosshair" },
  { id: "pan", label: "Pan", hint: "Drag to pan; drawings ignore the pointer" },
];

export function drawingLabel(d: Drawing) {
  if (d.type === "emoji") return `${d.emoji} Marker`;
  if ((d.type === "text" || d.type === "callout") && d.text.trim()) return d.text.trim().split("\n")[0];
  return TOOLS[d.type].label;
}

/** Closes on outside press and Escape; focus returns to the trigger. */
function useDismiss(open: boolean, close: () => void, root: React.RefObject<HTMLElement | null>,
                    trigger: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
      trigger.current?.focus();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, close, root, trigger]);
}

function menuKeys(e: KeyboardEvent<HTMLElement>) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]:not([disabled])")];
  const i = items.indexOf(document.activeElement as HTMLElement);
  const go = (n: number) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
  if (e.key === "ArrowDown") go(i + 1);
  else if (e.key === "ArrowUp") go(i - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(items.length - 1);
}

const railBtn = "relative grid size-8 shrink-0 place-items-center rounded-[6px] text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40";
const activeBtn = "bg-accent/15 text-accent hover:bg-accent/20 hover:text-accent";

/**
 * A panel floating to the right of its anchor. Fixed to the viewport so the rail's scrolling
 * never clips it, and nudged up when it would run off the bottom edge.
 */
function Floating({ anchor, children, className, ...rest }: {
  anchor: React.RefObject<HTMLElement | null>; children: ReactNode; className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const h = ref.current?.offsetHeight ?? 0;
      if (!a) return;
      setPos({ left: a.right + 6, top: Math.max(8, Math.min(a.top, window.innerHeight - h - 8)) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  return (
    <div ref={ref} {...rest} style={pos ?? { left: 0, top: 0, opacity: 0 }}
      className={clsx("glass fixed z-30 rounded-[8px]", className)}>
      {children}
    </div>
  );
}

function Flyout({ anchor, label, children, wide = false, onKeyDown }: {
  anchor: React.RefObject<HTMLElement | null>; label: string; children: ReactNode; wide?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
}) {
  return (
    <Floating anchor={anchor} role="menu" aria-label={label} onKeyDown={onKeyDown ?? menuKeys}
      className={clsx("p-1", wide ? "w-64" : "w-56")}>
      <p className="px-2 pt-1 pb-1 text-[11px] font-medium tracking-wider text-muted uppercase">{label}</p>
      {children}
    </Floating>
  );
}

function MenuTool({ id, active, onPick }: { id: DrawingType | CursorTool; active: boolean; onPick: () => void }) {
  const Icon = TOOL_ICONS[id];
  const def = id in TOOLS ? TOOLS[id as DrawingType] : null;
  const cursor = CURSORS.find((c) => c.id === id);
  return (
    <button type="button" role="menuitemradio" aria-checked={active} onClick={onPick}
      className={clsx("flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left text-[13px] outline-offset-[-2px]",
        active ? "bg-accent/15 text-ink" : "text-ink-2 hover:bg-panel-3/70 hover:text-ink")}>
      <Icon className={clsx("size-4 shrink-0", active && "text-accent")} strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{def?.label ?? cursor?.label}</span>
        <span className="block truncate text-[11px] text-muted">{def?.hint ?? cursor?.hint}</span>
      </span>
      {def?.shortcut && <kbd className="num text-[11px] text-muted">{shortcutLabel(def.shortcut)}</kbd>}
    </button>
  );
}

/** A tool group: the button arms the group's last-used tool, the chevron lists the others. */
function Group({ label, tools, tool, setTool, disabled, extra }: {
  label: string; tools: (DrawingType | CursorTool)[]; tool: Tool; setTool: (t: Tool) => void; disabled?: boolean;
  extra?: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState(tools[0]);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const close = () => setOpen(false);
  useDismiss(open, close, root, trigger);
  const inGroup = tools.includes(tool as DrawingType);
  const shown = inGroup ? (tool as DrawingType) : last;
  const Icon = TOOL_ICONS[shown];
  const def = shown in TOOLS ? TOOLS[shown as DrawingType] : null;
  const name = def?.label ?? CURSORS.find((c) => c.id === shown)?.label ?? label;

  useEffect(() => {
    if (!open || !root.current) return;
    const menu = root.current;
    (menu.querySelector<HTMLElement>("[role=menuitemradio][aria-checked=true]") ?? menu.querySelector<HTMLElement>("[role^=menuitem]"))?.focus();
  }, [open]);

  const pick = (t: DrawingType | CursorTool) => {
    setLast(t);
    setTool(t);
    setOpen(false);
  };

  return (
    <div ref={root} className="relative flex items-center">
      <button type="button" disabled={disabled} onClick={() => setTool(shown)} aria-pressed={inGroup}
        aria-label={name} data-tip={`${name}${def?.shortcut ? ` (${shortcutLabel(def.shortcut)})` : ""}`} data-tip-pos="right"
        className={clsx(railBtn, inGroup && activeBtn)}>
        <Icon className="size-4" strokeWidth={1.75} />
      </button>
      <button ref={trigger} type="button" disabled={disabled} onClick={() => setOpen((o) => !o)}
        aria-label={`${label} tools`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        className="grid h-8 w-3 place-items-center rounded-[4px] text-muted hover:bg-panel-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40">
        <ChevronRight aria-hidden className={clsx("size-3 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div id={menuId}>
          <Flyout anchor={root} label={label} wide={!!extra}>
            {tools.map((t) => <MenuTool key={t} id={t} active={tool === t} onPick={() => pick(t)} />)}
            {extra?.(close)}
          </Flyout>
        </div>
      )}
    </div>
  );
}

export function EmojiPicker({ value, onPick }: { value: string; onPick: (e: string) => void }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const groups = needle
    ? [{ id: "results", label: `Matching “${q.trim()}”`, items: ALL_EMOJI.filter((x) => x.name.includes(needle)) }]
    : EMOJI_GROUPS;
  return (
    <div className="px-1 pt-1 pb-0.5">
      <label className="relative block">
        <span className="sr-only">Search markers</span>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: risk, event, target…"
          className="h-7 w-full rounded-[6px] border border-line bg-panel pr-2 pl-7 text-[12px] text-ink placeholder:text-muted focus:border-accent/60 focus:outline-none" />
      </label>
      <div className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
        {groups.map((g) => (
          <div key={g.id}>
            <p className="px-1 pb-0.5 text-[11px] text-muted">{g.label}</p>
            {g.items.length === 0 ? <p className="px-1 py-2 text-[12px] text-ink-2">No marker matches. Try “flag” or “warning”.</p> : (
              <div className="grid grid-cols-8 gap-0.5">
                {g.items.map((x) => (
                  <button key={x.e} type="button" role="menuitemradio" aria-checked={value === x.e} aria-label={x.name.split(" ").slice(0, 2).join(" ")}
                    title={x.name} onClick={() => onPick(x.e)}
                    className={clsx("emoji grid size-7 place-items-center rounded-[6px] text-[17px] leading-none hover:bg-panel-3",
                      value === x.e && "bg-accent/15 ring-1 ring-accent/50")}>
                    {x.e}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ObjectsMenu({ store, selectedId, select }: {
  store: ChartDrawings; selectedId: string | null; select: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, close, root, trigger);
  const toggle = (id: string, key: "visible" | "locked") =>
    store.commit(store.drawings.map((d) => (d.id === id ? { ...d, [key]: !d[key] } : d)));
  const list = [...store.drawings].reverse();
  return (
    <div ref={root} className="relative">
      <button ref={trigger} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Drawings on this chart (${store.drawings.length})`} data-tip="Drawings on this chart" data-tip-pos="right"
        disabled={!store.ready} className={clsx(railBtn, open && "bg-panel-2 text-ink")}>
        <Layers className="size-4" strokeWidth={1.75} />
        {store.drawings.length > 0 && (
          <span className="num absolute -top-0.5 -right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-panel-3 px-0.5 text-[9.5px] text-ink">
            {store.drawings.length}
          </span>
        )}
      </button>
      {open && (
        <Flyout anchor={root} label={`Drawings (${store.drawings.length})`} wide onKeyDown={() => {}}>
          {list.length === 0 ? (
            <p className="px-2 pb-2 text-[12px] leading-relaxed text-ink-2">Nothing drawn on this chart yet. Pick a tool on the left, then click the chart.</p>
          ) : (
            <ul className="max-h-72 overflow-y-auto">
              {list.map((d) => {
                const Icon = TOOL_ICONS[d.type];
                return (
                  <li key={d.id} className={clsx("group flex items-center gap-1 rounded-[6px] pr-1", d.id === selectedId ? "bg-accent/15" : "hover:bg-panel-3/70")}>
                    <button type="button" role="menuitem" onClick={() => { select(d.id); }}
                      className={clsx("flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-[12.5px]", d.visible ? "text-ink" : "text-muted")}>
                      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} style={{ color: d.visible ? d.style.color : undefined }} />
                      <span className="truncate">{drawingLabel(d)}</span>
                    </button>
                    <button type="button" onClick={() => toggle(d.id, "visible")} aria-label={d.visible ? "Hide" : "Show"} aria-pressed={!d.visible}
                      className="grid size-6 place-items-center rounded-[4px] text-muted hover:bg-panel-3 hover:text-ink">
                      {d.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                    </button>
                    <button type="button" onClick={() => toggle(d.id, "locked")} aria-label={d.locked ? "Unlock" : "Lock"} aria-pressed={d.locked}
                      className={clsx("grid size-6 place-items-center rounded-[4px] hover:bg-panel-3 hover:text-ink", d.locked ? "text-ink" : "text-muted")}>
                      {d.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                    </button>
                    <button type="button" onClick={() => { store.commit(store.drawings.filter((x) => x.id !== d.id)); if (selectedId === d.id) select(null); }}
                      aria-label={`Delete ${drawingLabel(d)}`} className="grid size-6 place-items-center rounded-[4px] text-muted hover:bg-down/15 hover:text-down">
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Flyout>
      )}
    </div>
  );
}

function ClearAll({ store, select }: { store: ChartDrawings; select: (id: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useDismiss(open, close, root, trigger);
  const n = store.drawings.length;
  return (
    <div ref={root} className="relative">
      <button ref={trigger} type="button" disabled={!store.ready || n === 0} onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog" aria-expanded={open} aria-label="Delete all drawings" data-tip="Delete all drawings" data-tip-pos="right"
        className={clsx(railBtn, "hover:bg-down/15 hover:text-down")}>
        <Trash2 className="size-4" strokeWidth={1.75} />
      </button>
      {open && (
        <Floating anchor={root} role="alertdialog" aria-label="Delete all drawings" className="w-60 p-3">
          <p className="text-[13px] text-ink">Delete all {n} drawing{n === 1 ? "" : "s"} on this chart?</p>
          <p className="mt-1 text-[12px] text-ink-2">Locked drawings are deleted too. Undo ({MOD_LABEL} Z) brings them back.</p>
          <div className="mt-2.5 flex justify-end gap-1.5">
            <button type="button" onClick={() => { close(); trigger.current?.focus(); }}
              className="h-7 rounded-[6px] px-2.5 text-[12px] font-medium text-ink-2 hover:bg-panel-3 hover:text-ink">Cancel</button>
            <button type="button" autoFocus onClick={() => { store.commit([]); select(null); close(); }}
              className="h-7 rounded-[6px] border border-down/40 px-2.5 text-[12px] font-medium text-down hover:bg-down/10">Delete all</button>
          </div>
        </Floating>
      )}
    </div>
  );
}

const Sep = () => <div aria-hidden className="mx-1.5 my-1 h-px shrink-0 bg-line" />;

export function DrawingToolbar({ tool, setTool, emoji, setEmoji, store, selectedId, select, zoom, resetView }: {
  tool: Tool; setTool: (t: Tool) => void; emoji: string; setEmoji: (e: string) => void; store: ChartDrawings;
  selectedId: string | null; select: (id: string | null) => void; zoom: (factor: number) => void; resetView: () => void;
}) {
  const off = !store.ready;
  return (
    <div role="toolbar" aria-label="Drawing tools" aria-orientation="vertical"
      className="flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-line py-1.5 pl-0.5 [scrollbar-width:none]">
      <Group label="Cursor" tools={CURSORS.map((c) => c.id)} tool={tool} setTool={setTool} />
      <Sep />
      {TOOL_GROUPS.map((g) => (
        <Group key={g.id} label={g.label} tools={g.tools} tool={tool} setTool={setTool} disabled={off}
          extra={g.id === "notes" ? (close) => (
            <div className="mt-1 border-t border-line pt-1">
              <p className="px-2 pt-0.5 text-[11px] text-muted">Marker</p>
              <EmojiPicker value={emoji} onPick={(e) => { setEmoji(e); setTool("emoji"); close(); }} />
            </div>
          ) : undefined} />
      ))}
      <Sep />
      <div className="flex flex-col items-center gap-0.5 pr-3">
        <button type="button" onClick={() => zoom(0.7)} aria-label="Zoom in" data-tip="Zoom in (or scroll)" data-tip-pos="right" className={railBtn}>
          <ZoomIn className="size-4" strokeWidth={1.75} />
        </button>
        <button type="button" onClick={() => zoom(1 / 0.7)} aria-label="Zoom out" data-tip="Zoom out" data-tip-pos="right" className={railBtn}>
          <ZoomOut className="size-4" strokeWidth={1.75} />
        </button>
        <button type="button" onClick={resetView} aria-label="Reset view" data-tip="Fit all data" data-tip-pos="right" className={railBtn}>
          <RotateCcw className="size-4" strokeWidth={1.75} />
        </button>
        <Sep />
        <button type="button" onClick={store.undo} disabled={!store.canUndo} aria-label="Undo" data-tip={`Undo (${MOD_LABEL} Z)`} data-tip-pos="right" className={railBtn}>
          <Undo2 className="size-4" strokeWidth={1.75} />
        </button>
        <button type="button" onClick={store.redo} disabled={!store.canRedo} aria-label="Redo" data-tip={`Redo (${MOD_LABEL} Shift Z)`} data-tip-pos="right" className={railBtn}>
          <Redo2 className="size-4" strokeWidth={1.75} />
        </button>
        <Sep />
        <button type="button" onClick={() => store.setHidden(!store.hidden)} disabled={off || store.drawings.length === 0}
          aria-pressed={store.hidden} aria-label={store.hidden ? "Show drawings" : "Hide drawings"}
          data-tip={store.hidden ? "Show drawings" : "Hide drawings"} data-tip-pos="right" className={clsx(railBtn, store.hidden && "bg-panel-2 text-ink")}>
          {store.hidden ? <EyeOff className="size-4" strokeWidth={1.75} /> : <Eye className="size-4" strokeWidth={1.75} />}
        </button>
        <ObjectsMenu store={store} selectedId={selectedId} select={select} />
        <ClearAll store={store} select={select} />
      </div>
    </div>
  );
}
