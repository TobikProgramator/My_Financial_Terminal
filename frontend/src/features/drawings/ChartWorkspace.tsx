import clsx from "clsx";
import { AlertTriangle, Check, Loader2, Maximize2, Minimize2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { PriceChart } from "@/components/charts/PriceChart";
import { Button, Panel } from "@/components/ui";
import type { LayerState } from "./layer";
import { defaultStyle, newId, TOOLS, type Drawing, type DrawingStyle, type DrawingType, type Tool } from "./model";
import { PropertiesBar } from "./PropertiesBar";
import { DrawingToolbar } from "./Toolbar";
import { useChartDrawings, type ChartDrawings } from "./useChartDrawings";
import { useDrawingInteraction, type ChartHandle } from "./useDrawingInteraction";

type ChartProps = Omit<ComponentProps<typeof PriceChart>, "annotations" | "onChart" | "crosshair" | "wheel" | "height">;

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Save state in words; failures and conflicts carry their recovery actions. */
function SaveState({ store, compact }: { store: ChartDrawings; compact?: boolean }) {
  const s = store.status;
  if (s === "error" || s === "load-error" || s === "conflict") {
    return (
      <div role="alert" className="flex max-w-full min-w-0 flex-wrap items-center gap-1.5 text-[12px]">
        <AlertTriangle aria-hidden className="size-3.5 shrink-0 text-warn" />
        <span className="min-w-0 text-ink-2">
          {s === "load-error" ? "Saved drawings could not be loaded." : s === "conflict" ? store.error : "Drawings not saved."}
          {s === "error" && <span className="text-muted"> Kept in this browser until they are.</span>}
        </span>
        {s === "error" && <Button variant="ghost" className="h-6 px-2" onClick={store.retry}>Retry</Button>}
        {s === "load-error" && <Button variant="ghost" className="h-6 px-2" onClick={store.reload}>Retry</Button>}
        {s === "conflict" && (
          <>
            <Button variant="ghost" className="h-6 px-2" onClick={store.keepMine}>Keep mine</Button>
            <Button variant="ghost" className="h-6 px-2" onClick={store.takeSaved}>Load saved</Button>
          </>
        )}
      </div>
    );
  }
  if (compact) return null;
  const label = s === "saving" || s === "pending" ? "Saving…" : s === "saved" ? "Saved" : s === "loading" ? "Loading drawings…" : null;
  if (!label) return null;
  return (
    <span role="status" className="inline-flex items-center gap-1 text-[12px] text-muted">
      {s === "saved" ? <Check aria-hidden className="size-3.5 text-up" /> : <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />}
      {label}
    </span>
  );
}

function TextEditor({ at, initial, label, onChange, onDone, onCancel }: {
  at: { x: number; y: number; w: number; h: number };
  initial: string; label: string;
  onChange: (v: string) => void; onDone: (v: string) => void; onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (fn: () => void) => { if (!done.current) { done.current = true; fn(); } };
  const width = 240;
  const left = Math.max(8, Math.min(at.x, at.w - width - 8));
  const top = Math.max(8, Math.min(at.y, at.h - 110));
  return (
    <div className="glass absolute z-20 rounded-[8px] p-1.5" style={{ left, top, width }}>
      <label className="sr-only" htmlFor="chart-note">{label}</label>
      <textarea id="chart-note" autoFocus rows={Math.min(5, Math.max(2, value.split("\n").length))} maxLength={500} value={value}
        placeholder="e.g. Watch this support level"
        onChange={(e) => { setValue(e.target.value); onChange(e.target.value); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") { e.preventDefault(); finish(onCancel); }
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(() => onDone(value)); }
        }}
        onBlur={() => finish(() => onDone(value))}
        className="block w-full resize-none rounded-[6px] border border-line bg-panel px-2 py-1.5 text-[13px] leading-snug text-ink placeholder:text-muted focus:border-accent/60 focus:outline-none" />
      <p className="px-0.5 pt-1 text-[11px] text-muted">Enter to place · Shift Enter for a new line · Esc to cancel</p>
    </div>
  );
}

/**
 * The asset chart panel with an expandable drawing workspace. Expanding only restyles the same
 * panel (driven by `?chart=expanded`, so Back exits), so the chart instance, its range, interval,
 * indicators and view survive the switch untouched.
 */
export function ChartWorkspace({ instrumentId, symbol, title, actions, tour, chart, placeholder, footer }: {
  instrumentId: string;
  /** shown with the title in the workspace, where the page header is out of view */
  symbol: string;
  title: ReactNode;
  actions: ReactNode;
  tour?: string;
  chart: ChartProps | null;
  placeholder: ReactNode;
  footer?: (expanded: boolean) => ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const expanded = params.get("chart") === "expanded";
  const store = useChartDrawings(instrumentId);
  const [handle, setHandle] = useState<ChartHandle | null>(null);
  const [tool, setTool] = useState<Tool>("crosshair");
  const [emoji, setEmoji] = useState("🚩");
  // colour/width picked while a tool is armed; applies to the next drawings of that type
  const [toolStyle, setToolStyle] = useState<Partial<Record<DrawingType, Partial<DrawingStyle>>>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [editing, setEditing] = useState<{ drawing: Drawing; isNew: boolean; original: Drawing[] } | null>(null);
  const [, setViewTick] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  const expandBtn = useRef<HTMLButtonElement>(null);

  const setExpanded = useCallback((on: boolean) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (on) next.set("chart", "expanded"); else next.delete("chart");
      return next;
    });
  }, [setParams]);

  // leaving the workspace or switching instrument resets the transient tool state
  useEffect(() => {
    if (expanded) return;
    setTool("crosshair");
    setDraft(null);
    setHoverId(null);
  }, [expanded]);
  useEffect(() => {
    setSelectedId(null);
    setEditing(null);
    setDraft(null);
  }, [instrumentId]);

  const selected = store.drawings.find((d) => d.id === selectedId) ?? null;
  const interactive = expanded && (tool === "crosshair" || tool === "pointer");

  const select = useCallback((id: string | null) => setSelectedId(id), []);

  const editText = useCallback((d: Drawing, isNew: boolean) => {
    if (!isNew) store.beginGesture();
    setSelectedId(isNew ? null : d.id);
    setEditing({ drawing: d, isNew, original: store.drawings });
  }, [store]);

  const { cancelDraft } = useDrawingInteraction({
    handle, enabled: expanded && store.ready && !editing, tool, emoji, store, selectedId,
    select, setHover: setHoverId, setDraft, done: () => {}, editText, // tools stay armed; Esc or another tool ends them
    styleFor: (t) => toolStyle[t],
  });

  const annotations: LayerState = useMemo(() => ({
    drawings: store.drawings,
    selectedId: editing ? null : selectedId,
    hoverId,
    draft: editing?.isNew ? editing.drawing : draft,
    hidden: store.hidden,
    interactive,
  }), [store.drawings, selectedId, hoverId, draft, editing, store.hidden, interactive]);

  // keep the text editor glued to its anchor while the view moves
  useEffect(() => {
    if (!handle || !editing) return;
    const ts = handle.chart.timeScale();
    const bump = () => setViewTick((n) => n + 1);
    ts.subscribeVisibleLogicalRangeChange(bump);
    return () => ts.unsubscribeVisibleLogicalRangeChange(bump);
  }, [handle, editing]);

  const updateSelected = useCallback((fn: (d: Drawing) => Drawing) => {
    if (!selectedId) return;
    store.commit(store.drawings.map((d) => (d.id === selectedId ? fn(d) : d)));
  }, [selectedId, store]);

  const duplicate = useCallback(() => {
    if (!selected || !handle) return;
    // nudge the copy off the original, wherever it is (it may be scrolled out of view or off-screen)
    const { w, h } = handle.layer.paneSize();
    const from = handle.layer.toPx(selected.points[0]) ?? { x: w / 2, y: h / 2 };
    const copy: Drawing = { ...selected, id: newId(), locked: false, visible: true,
                            points: handle.layer.shift(selected.points, from, { x: from.x + 24, y: from.y - 24 }) };
    store.commit([...store.drawings, copy]);
    setSelectedId(copy.id);
  }, [selected, handle, store]);

  const remove = useCallback(() => {
    if (!selected || selected.locked) return;
    store.commit(store.drawings.filter((d) => d.id !== selected.id));
    setSelectedId(null);
  }, [selected, store]);

  const zoom = useCallback((factor: number) => {
    const ts = handle?.chart.timeScale();
    const r = ts?.getVisibleLogicalRange();
    if (!ts || !r) return;
    const mid = (r.from + r.to) / 2, half = ((r.to - r.from) / 2) * factor;
    ts.setVisibleLogicalRange({ from: mid - Math.max(half, 5), to: mid + Math.max(half, 5) });
  }, [handle]);

  const resetView = useCallback(() => {
    if (!handle) return;
    handle.chart.priceScale("right").applyOptions({ autoScale: true });
    handle.chart.timeScale().fitContent();
  }, [handle]);

  // page scroll stays put underneath; focus moves into the workspace and back out again
  useLayoutEffect(() => {
    if (!expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });
    const button = expandBtn;
    return () => {
      document.body.style.overflow = prev;
      // the Expand button is only mounted again once collapsed, so look it up after that render
      requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
    };
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || editing) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        // one step back at a time: placement, selection, tool, then the workspace itself
        if (panelRef.current?.querySelector("[aria-expanded=true]")) return;
        e.preventDefault();
        if (cancelDraft()) return;
        if (selectedId) { setSelectedId(null); return; }
        if (tool !== "crosshair") { setTool("crosshair"); return; }
        setExpanded(false);
        return;
      }
      if (mod && e.code === "KeyZ") { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); return; }
      if (mod && e.code === "KeyY") { e.preventDefault(); store.redo(); return; }
      if (mod && e.code === "KeyD") { e.preventDefault(); duplicate(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) { e.preventDefault(); remove(); return; }
      if (e.altKey && !mod && store.ready) {
        const t = Object.values(TOOLS).find((d) => d.shortcut?.code === e.code);
        if (t) { e.preventDefault(); setTool(t.id); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, editing, cancelDraft, selectedId, tool, setExpanded, store, duplicate, remove]);

  // Tab stays inside the workspace while it covers the page
  const trapTab = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!expanded || e.key !== "Tab" || !panelRef.current) return;
    const items = [...panelRef.current.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const editorAt = (() => {
    if (!editing || !handle) return null;
    const anchor = editing.drawing.type === "callout" ? editing.drawing.points[1] : editing.drawing.points[0];
    const p = handle.layer.toPx(anchor);
    const { w, h } = handle.layer.paneSize();
    return p ? { x: p.x, y: p.y, w, h } : null;
  })();

  const finishEdit = (text: string) => {
    if (!editing) return;
    const value = text.replace(/\s+$/, "");
    setEditing(null);
    if (editing.isNew) {
      if (!value) return; // an empty new note is not kept
      const d = { ...editing.drawing, text: value };
      store.commit([...store.drawings, d]);
      setSelectedId(d.id);
    } else {
      store.preview(store.drawings.map((d) => (d.id === editing.drawing.id ? { ...d, text: value } : d)));
      store.endGesture();
      setSelectedId(editing.drawing.id);
    }
  };

  const cancelEdit = () => {
    if (!editing) return;
    if (!editing.isNew) {
      store.preview(editing.original);
      store.endGesture();
      setSelectedId(editing.drawing.id);
    }
    setEditing(null);
  };

  const isDrawingTool = (t: Tool): t is DrawingType => t in TOOLS;
  const activeTool = tool in TOOLS ? TOOLS[tool as keyof typeof TOOLS] : null;

  return (
    <>
      {expanded && <div aria-hidden className="fixed inset-0 z-[69] bg-black/60 motion-safe:animate-in motion-safe:fade-in" onClick={() => setExpanded(false)} />}
      <Panel
        ref={panelRef}
        tour={tour}
        title={expanded ? <><span className="text-ink">{symbol}</span> · {title}</> : title}
        role={expanded ? "dialog" : undefined}
        aria-modal={expanded || undefined}
        aria-label={expanded ? `Chart workspace, ${symbol}` : undefined}
        tabIndex={expanded ? -1 : undefined}
        onKeyDown={trapTab}
        className={clsx(expanded && "focus-quiet fixed inset-0 z-[70] m-0! rounded-none shadow-2xl sm:inset-3 sm:rounded-[10px]")}
        bodyClassName={clsx(expanded && "flex min-h-0 flex-col")}
        actions={
          <>
            {expanded && <SaveState store={store} />}
            {actions}
            {expanded ? (
              <Button variant="ghost" onClick={() => setExpanded(false)} aria-label="Exit chart workspace" data-tip="Exit (Esc)" data-tip-pos="bottom">
                <Minimize2 aria-hidden className="size-3.5" />Exit
              </Button>
            ) : (
              <Button ref={expandBtn} variant="ghost" onClick={() => setExpanded(true)} disabled={!chart}
                aria-label="Expand chart and open drawing tools" data-tip="Expand · draw and annotate" data-tip-pos="bottom">
                <Maximize2 aria-hidden className="size-3.5" />Expand
              </Button>
            )}
          </>
        }
      >
        {!expanded && store.status !== "idle" && <div className="px-3 pt-2 empty:hidden"><SaveState store={store} compact /></div>}
        {!chart ? placeholder : (
          <div className={clsx(expanded ? "flex min-h-0 flex-1" : "")}>
            {expanded && (
              <DrawingToolbar tool={tool} setTool={setTool} emoji={emoji} setEmoji={setEmoji} store={store}
                selectedId={selectedId} select={select} zoom={zoom} resetView={resetView} />
            )}
            <div className={clsx("relative min-w-0", expanded && "flex-1")}>
              <PriceChart {...chart} height={expanded ? "fill" : 430} annotations={annotations} onChart={setHandle}
                crosshair={!expanded ? "magnet" : tool === "pointer" ? "hidden" : tool in TOOLS ? "normal" : "magnet"}
                wheel={expanded} />
              {expanded && editing && editorAt && (
                <TextEditor key={editing.drawing.id} at={editorAt} initial={editing.drawing.text}
                  label={editing.drawing.type === "callout" ? "Callout text" : "Note text"}
                  onChange={(v) => {
                    if (editing.isNew) setEditing({ ...editing, drawing: { ...editing.drawing, text: v } });
                    else store.preview(store.drawings.map((d) => (d.id === editing.drawing.id ? { ...d, text: v } : d)));
                  }}
                  onDone={finishEdit} onCancel={cancelEdit} />
              )}
              {expanded && (
                <div className="pointer-events-none absolute inset-x-0 bottom-9 z-10 flex justify-center">
                  {selected && !editing ? (
                    <PropertiesBar drawing={selected}
                      onStyle={(patch: Partial<DrawingStyle>) => updateSelected((d) => ({ ...d, style: { ...d.style, ...patch } }))}
                      onPatch={(patch) => updateSelected((d) => ({ ...d, ...patch }))}
                      onEditText={() => editText(selected, false)} onDuplicate={duplicate} onDelete={remove} />
                  ) : isDrawingTool(tool) && !editing ? (
                    <PropertiesBar
                      drawing={{ id: `tool-${tool}`, type: tool, points: [], text: "", emoji: "", visible: true, locked: false,
                                 style: { ...defaultStyle(tool), ...toolStyle[tool] } }}
                      onStyle={(patch: Partial<DrawingStyle>) => setToolStyle((m) => ({ ...m, [tool]: { ...m[tool], ...patch } }))}
                      onPatch={() => {}} onEditText={() => {}} onDuplicate={() => {}} onDelete={() => {}} />
                  ) : activeTool && !editing ? (
                    <p role="status" className="glass rounded-[8px] px-2.5 py-1 text-[12px] text-ink-2">
                      <span className="text-ink">{activeTool.label}</span> · {activeTool.hint} · Esc to cancel
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        )}
        {chart && footer?.(expanded)}
      </Panel>
    </>
  );
}
