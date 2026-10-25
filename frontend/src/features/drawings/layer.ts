import type {
  IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, ISeriesPrimitiveAxisView,
  Logical, PrimitiveHoveredItem, SeriesAttachedParameter, SeriesType, Time,
} from "lightweight-charts";
import {
  boxCorners, boxOf, channelOffset, distanceTo, extend, handlesOf, HANDLE_RADIUS, HIT_TOLERANCE, type Box, type Px,
} from "./geometry";
import { TimeMap, type Anchor, type Drawing } from "./model";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export interface LayerColors {
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  up: string;
  down: string;
}

export interface LayerState {
  drawings: Drawing[];
  selectedId: string | null;
  hoverId: string | null;
  draft: Drawing | null;
  hidden: boolean;
  /** whether drawings react to the pointer (cursor tools), shown as hover cursors */
  interactive: boolean;
}

export interface Hit { id: string; handle: number | null; distance: number }

const SANS = "'Geist Variable', 'Inter Variable', system-ui, -apple-system, sans-serif";
const EMOJI = "'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', 'Twemoji Mozilla', sans-serif";
const DAY = 86_400;
/** the swatch that means "text colour": drawn in the current theme's ink so notes survive a theme switch */
export const INK_SWATCH = "#e8edf3";

/**
 * Renders the user's drawings inside the chart pane through the lightweight-charts primitives API,
 * so everything is painted on the chart's own canvas in chart coordinates: it pans, zooms and
 * resizes with the data, and the crosshair and price labels keep working underneath.
 */
export class DrawingLayer implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private state: LayerState = { drawings: [], selectedId: null, hoverId: null, draft: null, hidden: false, interactive: false };
  /** label boxes from the last paint, for hit-testing text-bearing drawings */
  private labels = new Map<string, Box>();
  private readonly view: IPrimitivePaneView;
  private axisViews: ISeriesPrimitiveAxisView[] = [];

  constructor(
    private timeMap: TimeMap,
    private colors: LayerColors,
    private formatPrice: (p: number) => string,
    private isYield: boolean,
  ) {
    this.view = { zOrder: () => "top", renderer: () => ({ draw: (t) => this.paint(t) }) };
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart as IChartApi;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached() {
    this.chart = this.series = this.requestUpdate = null;
  }

  paneViews() {
    return [this.view];
  }

  updateAllViews() {
    // horizontal lines carry their price on the axis, like a price line
    this.axisViews = this.state.hidden ? [] : this.state.drawings
      .filter((d) => d.type === "hline" && d.visible)
      .map((d) => ({
        coordinate: () => this.series?.priceToCoordinate(d.points[0].p) ?? -100,
        text: () => this.formatPrice(d.points[0].p),
        textColor: () => this.colors.surface,
        backColor: () => this.color(d),
        visible: () => true,
        tickVisible: () => true,
      }));
  }

  priceAxisViews() {
    return this.axisViews;
  }

  setState(next: Partial<LayerState>) {
    this.state = { ...this.state, ...next };
    this.updateAllViews();
    this.requestUpdate?.();
  }

  // ---- coordinates --------------------------------------------------------------------------

  toPx(a: Anchor): Px | null {
    if (!this.chart || !this.series) return null;
    const x = this.chart.timeScale().logicalToCoordinate(this.timeMap.toLogical(a.t) as Logical);
    const y = this.series.priceToCoordinate(a.p);
    return x === null || y === null ? null : { x, y };
  }

  fromPx(p: Px): Anchor | null {
    if (!this.chart || !this.series) return null;
    const logical = this.chart.timeScale().coordinateToLogical(p.x);
    const price = this.series.coordinateToPrice(p.y);
    return logical === null || price === null ? null : { t: this.timeMap.toTime(logical), p: price };
  }

  /** Moves anchors by a pixel offset, measured in bars and price so the move follows the data. */
  shift(points: Anchor[], from: Px, to: Px): Anchor[] {
    const a = this.fromPx(from), b = this.fromPx(to);
    if (!a || !b) return points;
    const dl = this.timeMap.toLogical(b.t) - this.timeMap.toLogical(a.t);
    const dp = b.p - a.p;
    return points.map((q) => ({ t: this.timeMap.toTime(this.timeMap.toLogical(q.t) + dl), p: q.p + dp }));
  }

  paneSize(): { w: number; h: number } {
    if (!this.chart) return { w: 0, h: 0 };
    const s = this.chart.paneSize(0);
    return { w: s.width, h: s.height };
  }

  barsBetween(a: number, b: number) {
    return this.timeMap.barsBetween(a, b);
  }

  // ---- hit-testing ----------------------------------------------------------------------------

  /** The topmost drawing under a point, preferring the selected drawing's handles. */
  hit(p: Px): Hit | null {
    if (this.state.hidden) return null;
    const sel = this.state.drawings.find((d) => d.id === this.state.selectedId && d.visible);
    if (sel && !sel.locked) {
      const pts = this.project(sel);
      if (pts) {
        const handles = handlesOf(sel, pts);
        for (let i = 0; i < handles.length; i++) {
          const dist = Math.hypot(handles[i].x - p.x, handles[i].y - p.y);
          if (dist <= HANDLE_RADIUS + 3) return { id: sel.id, handle: i, distance: dist };
        }
      }
    }
    let best: Hit | null = null;
    for (let i = this.state.drawings.length - 1; i >= 0; i--) {
      const d = this.state.drawings[i];
      if (!d.visible) continue;
      const pts = this.project(d);
      if (!pts) continue;
      const dist = distanceTo(d, pts, p, this.labels.get(d.id));
      if (dist <= HIT_TOLERANCE && (!best || dist < best.distance)) best = { id: d.id, handle: null, distance: dist };
    }
    return best;
  }

  /** Native hover hook: lets the chart show a move/resize cursor over drawings. */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (!this.state.interactive) return null;
    const h = this.hit({ x, y });
    if (!h) return null;
    const d = this.state.drawings.find((q) => q.id === h.id);
    return {
      externalId: h.id,
      zOrder: "top",
      distance: h.distance,
      cursorStyle: d?.locked ? "pointer" : h.handle !== null ? "grab" : "move",
    };
  }

  private project(d: Drawing): Px[] | null {
    return this.toPxAll(d.points);
  }

  toPxAll(points: Anchor[]): Px[] | null {
    const out: Px[] = [];
    for (const a of points) {
      const p = this.toPx(a);
      if (!p) return null;
      out.push(p);
    }
    return out;
  }

  // ---- painting -------------------------------------------------------------------------------

  private paint(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      this.labels.clear();
      const size = { w: mediaSize.width, h: mediaSize.height };
      if (!this.state.hidden) {
        for (const d of this.state.drawings) {
          if (!d.visible) continue;
          const pts = this.project(d);
          if (pts) this.drawOne(ctx, d, pts, size);
        }
      }
      const draft = this.state.draft;
      if (draft) {
        const pts = this.project(draft);
        if (pts) this.drawOne(ctx, draft, pts, size);
      }
      const sel = this.state.drawings.find((d) => d.id === this.state.selectedId);
      const hov = this.state.drawings.find((d) => d.id === this.state.hoverId && d.id !== this.state.selectedId);
      if (sel && sel.visible && !this.state.hidden) this.drawSelection(ctx, sel, 1);
      if (hov && hov.visible && !this.state.hidden && this.state.interactive) this.drawSelection(ctx, hov, 0.45);
    });
  }

  private color(d: Drawing) {
    return d.style.color.toLowerCase() === INK_SWATCH ? this.colors.ink : d.style.color;
  }

  private stroke(ctx: CanvasRenderingContext2D, d: Drawing) {
    ctx.strokeStyle = this.color(d);
    ctx.lineWidth = d.style.width;
    ctx.lineCap = d.style.dash === "dotted" ? "round" : "butt";
    ctx.lineJoin = "round";
    const w = d.style.width;
    ctx.setLineDash(d.style.dash === "dashed" ? [6 + w * 2, 4 + w] : d.style.dash === "dotted" ? [0.1, 3 + w * 1.5] : []);
  }

  private fill(ctx: CanvasRenderingContext2D, d: Drawing, alpha = d.style.fill) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color(d);
  }

  private line(ctx: CanvasRenderingContext2D, a: Px, b: Px) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  private drawOne(ctx: CanvasRenderingContext2D, d: Drawing, pts: Px[], size: { w: number; h: number }) {
    ctx.save();
    this.stroke(ctx, d);
    const [a, b, c] = pts;
    switch (d.type) {
      case "trend": this.line(ctx, a, b); break;
      case "ray": { const [s, e] = extend(a, b, false); this.line(ctx, s, e); break; }
      case "extended": { const [s, e] = extend(a, b, true); this.line(ctx, s, e); break; }
      case "hline": this.line(ctx, { x: 0, y: a.y }, { x: size.w, y: a.y }); break;
      case "vline": this.line(ctx, { x: a.x, y: 0 }, { x: a.x, y: size.h }); break;
      case "channel": {
        const third = c ?? b;
        const [a2, b2] = channelOffset(a, b, third);
        if (d.style.fill > 0) {
          ctx.save();
          this.fill(ctx, d);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b2.x, b2.y); ctx.lineTo(a2.x, a2.y);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        this.line(ctx, a, b);
        if (c) {
          this.line(ctx, a2, b2);
          ctx.save();
          ctx.globalAlpha = 0.5;
          ctx.setLineDash([4, 4]);
          this.line(ctx, { x: (a.x + a2.x) / 2, y: (a.y + a2.y) / 2 }, { x: (b.x + b2.x) / 2, y: (b.y + b2.y) / 2 });
          ctx.restore();
        }
        break;
      }
      case "rect": {
        const bx = boxOf(a, b);
        if (d.style.fill > 0) { ctx.save(); this.fill(ctx, d); ctx.fillRect(bx.x, bx.y, bx.w, bx.h); ctx.restore(); }
        ctx.strokeRect(bx.x, bx.y, bx.w, bx.h);
        break;
      }
      case "ellipse": {
        const bx = boxOf(a, b);
        ctx.beginPath();
        ctx.ellipse(bx.x + bx.w / 2, bx.y + bx.h / 2, bx.w / 2, bx.h / 2, 0, 0, Math.PI * 2);
        if (d.style.fill > 0) { ctx.save(); this.fill(ctx, d); ctx.fill(); ctx.restore(); }
        ctx.stroke();
        break;
      }
      case "brush": {
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
        break;
      }
      case "arrow": {
        this.line(ctx, a, b);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const len = 9 + d.style.width * 2;
        ctx.setLineDash([]);
        ctx.fillStyle = this.color(d);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - len * Math.cos(ang - 0.42), b.y - len * Math.sin(ang - 0.42));
        ctx.lineTo(b.x - len * Math.cos(ang + 0.42), b.y - len * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
        break;
      }
      case "text": this.drawText(ctx, d, a); break;
      case "callout": this.drawCallout(ctx, d, a, b); break;
      case "emoji": {
        ctx.font = `${d.style.font_size}px ${EMOJI}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(d.emoji, a.x, a.y);
        const s = d.style.font_size;
        this.labels.set(d.id, { x: a.x - s * 0.6, y: a.y - s * 0.6, w: s * 1.2, h: s * 1.2 });
        break;
      }
      case "price_range": case "date_range": case "date_price_range": this.drawMeasure(ctx, d, a, b); break;
    }
    ctx.restore();
  }

  private textLines(d: Drawing, placeholder: string) {
    return (d.text.trim() ? d.text : placeholder).split("\n").slice(0, 12);
  }

  private drawText(ctx: CanvasRenderingContext2D, d: Drawing, a: Px) {
    const fs = d.style.font_size;
    ctx.font = `500 ${fs}px ${SANS}`;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    const lines = this.textLines(d, "Note");
    const lh = Math.round(fs * 1.35);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.globalAlpha = d.text.trim() ? 1 : 0.55;
    ctx.fillStyle = this.color(d);
    lines.forEach((l, i) => ctx.fillText(l, a.x, a.y + i * lh));
    this.labels.set(d.id, { x: a.x, y: a.y, w, h: lines.length * lh });
  }

  private drawCallout(ctx: CanvasRenderingContext2D, d: Drawing, a: Px, b: Px) {
    const fs = d.style.font_size;
    ctx.font = `500 ${fs}px ${SANS}`;
    const lines = this.textLines(d, "Callout");
    const lh = Math.round(fs * 1.35);
    const padX = 8, padY = 6;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + padX * 2;
    const h = lines.length * lh + padY * 2 - (lh - fs);
    const box = { x: b.x, y: b.y - h / 2, w, h };
    // leader from the point to the nearest edge of the label
    const tx = Math.max(box.x, Math.min(a.x, box.x + box.w));
    const ty = Math.max(box.y, Math.min(a.y, box.y + box.h));
    this.line(ctx, a, { x: tx, y: ty });
    ctx.setLineDash([]);
    ctx.fillStyle = this.color(d);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 2.5 + d.style.width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.colors.surface;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 6);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = this.colors.ink;
    ctx.globalAlpha = d.text.trim() ? 1 : 0.55;
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, box.x + padX, box.y + padY + i * lh));
    this.labels.set(d.id, box);
  }

  private drawMeasure(ctx: CanvasRenderingContext2D, d: Drawing, a: Px, b: Px) {
    const [p0, p1] = d.points;
    const bx = boxOf(a, b);
    const vertical = d.type !== "date_range";
    const horizontal = d.type !== "price_range";
    const dp = p1.p - p0.p;
    const tint = d.type === "date_range" ? this.color(d) : dp >= 0 ? this.colors.up : this.colors.down;
    ctx.save();
    ctx.globalAlpha = d.style.fill;
    ctx.fillStyle = tint;
    ctx.fillRect(bx.x, bx.y, bx.w, bx.h);
    ctx.restore();
    ctx.strokeStyle = tint;
    const midX = bx.x + bx.w / 2, midY = bx.y + bx.h / 2;
    if (vertical) this.arrowLine(ctx, { x: midX, y: a.y }, { x: midX, y: b.y });
    if (horizontal) this.arrowLine(ctx, { x: a.x, y: midY }, { x: b.x, y: midY });

    const parts: string[] = [];
    if (vertical) {
      const change = this.isYield
        ? `${dp >= 0 ? "+" : "−"}${Math.abs(dp * 100).toFixed(1)} bp`
        : `${dp >= 0 ? "+" : "−"}${this.formatPrice(Math.abs(dp))} (${dp >= 0 ? "+" : "−"}${Math.abs(p0.p ? (dp / p0.p) * 100 : 0).toFixed(2)}%)`;
      parts.push(change);
    }
    if (horizontal) {
      const bars = this.barsBetween(p0.t, p1.t);
      const days = Math.round(Math.abs(p1.t - p0.t) / DAY);
      parts.push(`${bars} bar${bars === 1 ? "" : "s"}, ${days} day${days === 1 ? "" : "s"}`);
    }
    const text = parts.join(" · ");
    ctx.font = `500 12px ${SANS}`;
    const tw = ctx.measureText(text).width + 14;
    const below = b.y >= a.y;
    const lx = midX - tw / 2;
    const ly = below ? bx.y + bx.h + 6 : bx.y - 6 - 22;
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.colors.surface;
    ctx.beginPath();
    ctx.roundRect(lx, ly, tw, 22, 5);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.strokeStyle = tint;
    ctx.stroke();
    ctx.fillStyle = this.colors.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, midX, ly + 11);
    this.labels.set(d.id, { x: Math.min(bx.x, lx), y: Math.min(bx.y, ly), w: Math.max(bx.w, tw), h: bx.h + 28 });
  }

  private arrowLine(ctx: CanvasRenderingContext2D, a: Px, b: Px) {
    if (Math.hypot(b.x - a.x, b.y - a.y) < 2) return;
    this.line(ctx, a, b);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.beginPath();
    ctx.moveTo(b.x - 6 * Math.cos(ang - 0.5), b.y - 6 * Math.sin(ang - 0.5));
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - 6 * Math.cos(ang + 0.5), b.y - 6 * Math.sin(ang + 0.5));
    ctx.stroke();
  }

  private drawSelection(ctx: CanvasRenderingContext2D, d: Drawing, alpha: number) {
    const pts = this.project(d);
    if (!pts) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    const box = this.labels.get(d.id);
    if (box && ["text", "emoji", "callout"].includes(d.type)) {
      ctx.strokeStyle = this.colors.accent;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(box.x - 4, box.y - 4, box.w + 8, box.h + 8);
      ctx.setLineDash([]);
    }
    let handles = handlesOf(d, pts);
    if (d.type === "hline" || d.type === "vline") {
      // a grip in the middle of the visible line; dragging anywhere on the line moves it
      const { w, h } = this.paneSize();
      handles = d.type === "hline" ? [{ x: w / 2, y: pts[0].y }] : [{ x: pts[0].x, y: h / 2 }];
    }
    const outline = d.type === "ellipse" ? boxCorners(pts[0], pts[1])
      : d.type === "brush" ? boxCorners(
        { x: Math.min(...pts.map((p) => p.x)) - 4, y: Math.min(...pts.map((p) => p.y)) - 4 },
        { x: Math.max(...pts.map((p) => p.x)) + 4, y: Math.max(...pts.map((p) => p.y)) + 4 })
        : null;
    if (outline) {
      // ellipse: the bounds its corner handles resize; freehand: the stroke's extent (moved as a whole)
      ctx.strokeStyle = this.colors.muted;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const h of handles) {
      ctx.beginPath();
      ctx.arc(h.x, h.y, HANDLE_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = this.colors.surface;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = d.locked ? this.colors.muted : this.colors.accent;
      ctx.stroke();
    }
    ctx.restore();
  }
}
