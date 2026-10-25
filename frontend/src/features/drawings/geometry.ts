import type { Anchor, Drawing, DrawingType } from "./model";

export interface Px { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

/** Pixel distance within which a pointer counts as touching a line or handle. */
export const HIT_TOLERANCE = 6;
export const HANDLE_RADIUS = 4.5;

const BOXED: DrawingType[] = ["rect", "ellipse", "price_range", "date_range", "date_price_range"];
export const isBoxed = (t: DrawingType) => BOXED.includes(t);

export function distToSegment(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}

/** The visible segment of a ray (from a through b) or an extended line, clipped generously. */
export function extend(a: Px, b: Px, both: boolean, reach = 20_000): [Px, Px] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const k = reach / len;
  const far = { x: a.x + dx * k, y: a.y + dy * k };
  return both ? [{ x: a.x - dx * k, y: a.y - dy * k }, far] : [a, far];
}

/** Channel: the parallel line through the third anchor, as [a', b']. */
export function channelOffset(a: Px, b: Px, c: Px): [Px, Px] {
  if (Math.abs(b.x - a.x) < 1e-6) {
    const dx = c.x - a.x;
    return [{ x: a.x + dx, y: a.y }, { x: b.x + dx, y: b.y }];
  }
  const slope = (b.y - a.y) / (b.x - a.x);
  const dy = c.y - (a.y + slope * (c.x - a.x));
  return [{ x: a.x, y: a.y + dy }, { x: b.x, y: b.y + dy }];
}

export function boxOf(a: Px, b: Px): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Corner handles of a two-anchor box, in order p0, (p1.t,p0.p), p1, (p0.t,p1.p). */
export function boxCorners(a: Px, b: Px): Px[] {
  return [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
}

/** Where the drag handles of a drawing sit, in pixels. */
export function handlesOf(d: Drawing, pts: Px[]): Px[] {
  if (isBoxed(d.type)) return pts.length >= 2 ? boxCorners(pts[0], pts[1]) : [];
  if (["trend", "ray", "extended", "arrow", "callout", "channel"].includes(d.type)) return pts;
  return [];
}

/** Applies a dragged handle to a drawing's anchors. */
export function moveHandle(d: Drawing, handle: number, to: Anchor): Anchor[] {
  const p = d.points.map((x) => ({ ...x }));
  if (isBoxed(d.type)) {
    const [a, b] = p;
    if (handle === 0) { a.t = to.t; a.p = to.p; }
    if (handle === 1) { b.t = to.t; a.p = to.p; }
    if (handle === 2) { b.t = to.t; b.p = to.p; }
    if (handle === 3) { a.t = to.t; b.p = to.p; }
    return [a, b];
  }
  p[handle] = { ...to };
  return p;
}

/**
 * Pixel-space distance from the pointer to a drawing. Filled or text-like bodies count as 0 inside.
 * `labelBox` is the last rendered bounding box for text-bearing drawings.
 */
export function distanceTo(d: Drawing, pts: Px[], p: Px, labelBox?: Box): number {
  const [a, b, c] = pts;
  const inside = (bx: Box, pad = 0) => p.x >= bx.x - pad && p.x <= bx.x + bx.w + pad && p.y >= bx.y - pad && p.y <= bx.y + bx.h + pad;
  switch (d.type) {
    case "trend": case "arrow": return distToSegment(p, a, b);
    case "ray": { const [s, e] = extend(a, b, false); return distToSegment(p, s, e); }
    case "extended": { const [s, e] = extend(a, b, true); return distToSegment(p, s, e); }
    case "hline": return Math.abs(p.y - a.y);
    case "vline": return Math.abs(p.x - a.x);
    case "channel": {
      const [a2, b2] = channelOffset(a, b, c);
      const edge = Math.min(distToSegment(p, a, b), distToSegment(p, a2, b2));
      if (d.style.fill > 0 && pointInPolygon(p, [a, b, b2, a2])) return Math.min(edge, HIT_TOLERANCE - 1);
      return edge;
    }
    case "rect": case "price_range": case "date_range": case "date_price_range": {
      const bx = boxOf(a, b);
      const corners = boxCorners(a, b);
      const edge = Math.min(...corners.map((q, i) => distToSegment(p, q, corners[(i + 1) % 4])));
      const filled = d.type !== "rect" || d.style.fill > 0;
      return filled && inside(bx) ? Math.min(edge, HIT_TOLERANCE - 1) : edge;
    }
    case "ellipse": {
      const bx = boxOf(a, b);
      const rx = bx.w / 2 || 1, ry = bx.h / 2 || 1;
      const nx = (p.x - (bx.x + rx)) / rx, ny = (p.y - (bx.y + ry)) / ry;
      const r = Math.hypot(nx, ny);
      const edge = Math.abs(r - 1) * Math.min(rx, ry);
      return d.style.fill > 0 && r <= 1 ? Math.min(edge, HIT_TOLERANCE - 1) : edge;
    }
    case "brush": {
      let best = Infinity;
      for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
      return best;
    }
    case "callout": {
      const line = distToSegment(p, a, b);
      return labelBox && inside(labelBox, 2) ? 0 : line;
    }
    case "text": case "emoji":
      return labelBox && inside(labelBox, 3) ? 0 : Infinity;
  }
}

export function pointInPolygon(p: Px, poly: Px[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-9) + a.x) hit = !hit;
  }
  return hit;
}

/** Drops freehand samples closer than `min` px apart so long strokes stay light. */
export function thin(points: Px[], min = 2): Px[] {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const last = out[out.length - 1];
    if (Math.hypot(points[i].x - last.x, points[i].y - last.y) >= min) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out;
}
