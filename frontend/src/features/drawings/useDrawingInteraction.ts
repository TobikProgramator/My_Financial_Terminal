import type { IChartApi } from "lightweight-charts";
import { useEffect, useRef } from "react";
import { moveHandle, thin, type Px } from "./geometry";
import type { DrawingLayer } from "./layer";
import { defaultStyle, newId, TOOLS, type Anchor, type Drawing, type DrawingType, type Tool } from "./model";
import type { ChartDrawings } from "./useChartDrawings";

export interface ChartHandle { chart: IChartApi; layer: DrawingLayer; el: HTMLDivElement }

export interface InteractionOptions {
  handle: ChartHandle | null;
  enabled: boolean;
  tool: Tool;
  emoji: string;
  store: ChartDrawings;
  selectedId: string | null;
  select: (id: string | null) => void;
  setHover: (id: string | null) => void;
  setDraft: (d: Drawing | null) => void;
  /** a drawing tool finished: go back to the cursor */
  done: () => void;
  /** style overrides for new drawings of a type (e.g. the colour picked while a tool is active) */
  styleFor?: (type: DrawingType) => Partial<Drawing["style"]> | undefined;
  /** open the text editor for a new or existing text-bearing drawing */
  editText: (d: Drawing, isNew: boolean) => void;
}

type Gesture =
  | { kind: "create"; draft: Drawing; fixed: number; downAt: Px; moved: boolean }
  | { kind: "brush"; draft: Drawing; px: Px[] }
  | { kind: "move"; id: string; handle: number | null; from: Px; start: Drawing };

const DRAG_THRESHOLD = 4;
const isDrawingTool = (t: Tool): t is DrawingType => t in TOOLS;

/**
 * Pointer handling for drawing and editing. Gestures that belong to a drawing are claimed in the
 * capture phase (preventDefault stops the chart's own mouse handlers, so a drag never also pans);
 * everything else falls through to lightweight-charts for panning, zooming and the crosshair.
 */
export function useDrawingInteraction(o: InteractionOptions) {
  const opts = useRef(o);
  useEffect(() => { opts.current = o; });
  const gesture = useRef<Gesture | null>(null);

  const { handle, enabled, tool } = o;

  // drawing tools own the pointer: the chart must not pan or scale under a touch stroke either
  useEffect(() => {
    if (!handle) return;
    const drawing = enabled && isDrawingTool(tool);
    handle.chart.applyOptions({
      handleScroll: { pressedMouseMove: !drawing, horzTouchDrag: !drawing },
      handleScale: { axisPressedMouseMove: true, pinch: !drawing },
    });
    handle.el.style.touchAction = drawing ? "none" : "";
    handle.el.dataset.tool = !enabled ? "" : drawing ? "draw" : tool;
  }, [handle, enabled, tool]);

  // a half-placed drawing is dropped when the tool changes or editing ends
  useEffect(() => {
    if (gesture.current?.kind === "create" || gesture.current?.kind === "brush") {
      gesture.current = null;
      opts.current.setDraft(null);
    }
  }, [tool, enabled]);

  useEffect(() => {
    if (!handle || !enabled) return;
    const { el, layer } = handle;

    const local = (e: PointerEvent): Px => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPane = (p: Px) => {
      const s = layer.paneSize();
      return p.x >= 0 && p.y >= 0 && p.x <= s.w && p.y <= s.h;
    };
    const claim = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture?.(e.pointerId);
    };

    const finish = (draft: Drawing) => {
      const { store, setDraft, done, editText } = opts.current;
      const def = TOOLS[draft.type];
      const pts = layer.toPxAll(draft.points);
      // a zero-size line or box is almost always a stray click; don't keep it
      if (def.points !== 1 && pts && pts.every((p) => Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < 3)) {
        setDraft(null);
        return;
      }
      setDraft(null);
      if (draft.type === "callout") {
        editText(draft, true);
      } else {
        store.commit([...store.drawings, draft]);
      }
      done();
    };

    const blank = (type: DrawingType, points: Anchor[]): Drawing => ({
      id: newId(), type, points, style: { ...defaultStyle(type), ...opts.current.styleFor?.(type) }, text: "", emoji: type === "emoji" ? opts.current.emoji : "",
      visible: true, locked: false,
    });

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const p = local(e);
      if (!inPane(p)) return;
      const { tool: t, store, select, setDraft, editText } = opts.current;
      const g = gesture.current;

      if (isDrawingTool(t)) {
        claim(e);
        const a = layer.fromPx(p);
        if (!a) return;
        const def = TOOLS[t];
        if (g?.kind === "create") {
          // click-by-click placement: fix the floating point, then float a new one
          const fixed = g.fixed + 1;
          if (fixed >= (def.points as number)) {
            gesture.current = null;
            finish({ ...g.draft, points: g.draft.points.slice(0, fixed) });
          } else {
            const draft = { ...g.draft, points: [...g.draft.points.slice(0, fixed), a] };
            gesture.current = { ...g, draft, fixed };
            setDraft(draft);
          }
          return;
        }
        if (def.points === 1) {
          const d = blank(t, [a]);
          if (t === "text") { editText(d, true); opts.current.done(); return; }
          finish(d);
          return;
        }
        if (def.points === "stroke") {
          const draft = blank(t, [a]);
          gesture.current = { kind: "brush", draft, px: [p] };
          setDraft(draft);
          return;
        }
        const draft = blank(t, [a, a]);
        gesture.current = { kind: "create", draft, fixed: 1, downAt: p, moved: false };
        setDraft(draft);
        return;
      }

      if (t === "pan") return;
      const hit = layer.hit(p);
      if (!hit) {
        select(null);
        return; // empty space: the chart pans as usual
      }
      claim(e);
      select(hit.id);
      const d = store.drawings.find((x) => x.id === hit.id);
      if (!d || d.locked) return;
      store.beginGesture();
      gesture.current = { kind: "move", id: d.id, handle: hit.handle, from: p, start: d };
    };

    const onMove = (e: PointerEvent) => {
      const p = local(e);
      const g = gesture.current;
      const { store, setDraft, setHover, tool: t } = opts.current;
      if (!g) {
        if (t === "crosshair" || t === "pointer") {
          const hit = inPane(p) ? layer.hit(p) : null;
          setHover(hit?.id ?? null);
        }
        return;
      }
      e.preventDefault();
      if (g.kind === "move") {
        const a = layer.fromPx(p);
        if (!a) return;
        const s = g.start;
        let points: Anchor[];
        if (g.handle !== null) points = moveHandle(s, g.handle, a);
        else points = layer.shift(s.points, g.from, p);
        if (s.type === "hline") points = [{ t: s.points[0].t, p: points[0].p }];
        if (s.type === "vline") points = [{ t: points[0].t, p: s.points[0].p }];
        store.preview(store.drawings.map((d) => (d.id === s.id ? { ...d, points } : d)));
        return;
      }
      const a = layer.fromPx(p);
      if (!a) return;
      if (g.kind === "brush") {
        const last = g.px[g.px.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 2 || g.px.length >= 1500) return;
        g.px.push(p);
        g.draft = { ...g.draft, points: [...g.draft.points, a] };
        setDraft(g.draft);
        return;
      }
      if (!g.moved && Math.hypot(p.x - g.downAt.x, p.y - g.downAt.y) > DRAG_THRESHOLD) g.moved = true;
      g.draft = { ...g.draft, points: [...g.draft.points.slice(0, g.fixed), a] };
      setDraft(g.draft);
    };

    const onUp = (e: PointerEvent) => {
      const g = gesture.current;
      if (!g) return;
      el.releasePointerCapture?.(e.pointerId);
      const { store, setDraft } = opts.current;
      if (g.kind === "move") {
        gesture.current = null;
        store.endGesture();
        return;
      }
      if (g.kind === "brush") {
        gesture.current = null;
        const pts = thin(g.px);
        const anchors = pts.map((q) => layer.fromPx(q)).filter((q): q is Anchor => q !== null);
        setDraft(null);
        if (anchors.length >= 2) {
          const d = { ...g.draft, points: anchors };
          store.commit([...store.drawings, d]);
        }
        // freehand stays armed so strokes can follow one another; Esc or another tool ends it
        return;
      }
      // press-drag-release places the second point; a plain click waits for the next click
      if (g.kind === "create" && g.moved && g.fixed === 1) {
        const need = TOOLS[g.draft.type].points as number;
        const fixed = 2;
        if (fixed >= need) {
          gesture.current = null;
          finish({ ...g.draft, points: g.draft.points.slice(0, 2) });
        } else {
          const draft = { ...g.draft, points: [...g.draft.points.slice(0, 2), g.draft.points[1]] };
          gesture.current = { ...g, draft, fixed };
          setDraft(draft);
        }
      }
    };

    const onLeave = () => opts.current.setHover(null);

    // double-click a note or callout to edit its text
    const onDouble = (e: MouseEvent) => {
      const { tool: t, store, editText } = opts.current;
      if (t !== "crosshair" && t !== "pointer") return;
      const r = el.getBoundingClientRect();
      const hit = layer.hit({ x: e.clientX - r.left, y: e.clientY - r.top });
      const d = hit && store.drawings.find((x) => x.id === hit.id);
      if (d && !d.locked && (d.type === "text" || d.type === "callout")) {
        e.preventDefault();
        e.stopPropagation();
        editText(d, false);
      }
    };

    el.addEventListener("pointerdown", onDown, { capture: true });
    el.addEventListener("pointermove", onMove, { capture: true });
    el.addEventListener("pointerup", onUp, { capture: true });
    el.addEventListener("pointercancel", onUp, { capture: true });
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("dblclick", onDouble, { capture: true });
    return () => {
      el.removeEventListener("dblclick", onDouble, { capture: true });
      el.removeEventListener("pointerdown", onDown, { capture: true });
      el.removeEventListener("pointermove", onMove, { capture: true });
      el.removeEventListener("pointerup", onUp, { capture: true });
      el.removeEventListener("pointercancel", onUp, { capture: true });
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [handle, enabled]);

  /** Escape: drop a half-placed drawing. Returns whether there was one. */
  return {
    cancelDraft(): boolean {
      const g = gesture.current;
      if (g && g.kind !== "move") {
        gesture.current = null;
        opts.current.setDraft(null);
        return true;
      }
      return false;
    },
  };
}
