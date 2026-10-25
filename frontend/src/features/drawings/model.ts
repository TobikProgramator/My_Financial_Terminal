/**
 * Chart drawings: user-authored lines, shapes, notes and markers anchored to chart coordinates.
 *
 * An anchor is (unix time, price in the instrument's quote units). Times may fall between bars or
 * beyond the data, so a drawing keeps its place across ranges, intervals and chart types.
 */

import type { DrawingStyle, DrawingType } from "@/lib/types";

export type { Anchor, Dash, Drawing, DrawingStyle, DrawingType } from "@/lib/types";

export type CursorTool = "crosshair" | "pointer" | "pan";
export type Tool = CursorTool | DrawingType;

export interface ToolDef {
  id: DrawingType;
  label: string;
  /** anchors placed by clicking; brush is a freehand stroke */
  points: 1 | 2 | 3 | "stroke";
  shortcut?: { code: string; key: string };
  hint: string;
}

export const TOOLS: Record<DrawingType, ToolDef> = {
  trend: { id: "trend", label: "Trend line", points: 2, shortcut: { code: "KeyT", key: "T" }, hint: "Click two points, or drag" },
  ray: { id: "ray", label: "Ray", points: 2, hint: "Click a start and a direction" },
  extended: { id: "extended", label: "Extended line", points: 2, hint: "Click two points; the line runs both ways" },
  hline: { id: "hline", label: "Horizontal line", points: 1, shortcut: { code: "KeyH", key: "H" }, hint: "Click a price level" },
  vline: { id: "vline", label: "Vertical line", points: 1, shortcut: { code: "KeyV", key: "V" }, hint: "Click a date" },
  channel: { id: "channel", label: "Parallel channel", points: 3, hint: "Click two points, then the channel width" },
  rect: { id: "rect", label: "Rectangle", points: 2, shortcut: { code: "KeyR", key: "R" }, hint: "Click opposite corners, or drag" },
  ellipse: { id: "ellipse", label: "Ellipse", points: 2, hint: "Click opposite corners of its bounds" },
  brush: { id: "brush", label: "Freehand", points: "stroke", hint: "Press and drag to draw" },
  text: { id: "text", label: "Text note", points: 1, shortcut: { code: "KeyN", key: "N" }, hint: "Click where the note goes" },
  callout: { id: "callout", label: "Callout", points: 2, hint: "Click the point, then where the label sits" },
  arrow: { id: "arrow", label: "Arrow", points: 2, hint: "Click the tail, then the head" },
  emoji: { id: "emoji", label: "Marker", points: 1, hint: "Click where the marker goes" },
  price_range: { id: "price_range", label: "Price range", points: 2, shortcut: { code: "KeyM", key: "M" }, hint: "Click two prices" },
  date_range: { id: "date_range", label: "Date range", points: 2, hint: "Click two dates" },
  date_price_range: { id: "date_price_range", label: "Date and price range", points: 2, hint: "Click opposite corners" },
};

export const TOOL_GROUPS: { id: string; label: string; tools: DrawingType[] }[] = [
  { id: "lines", label: "Lines", tools: ["trend", "ray", "extended", "hline", "vline", "channel"] },
  { id: "shapes", label: "Shapes", tools: ["rect", "ellipse", "brush"] },
  { id: "notes", label: "Annotations", tools: ["text", "callout", "arrow", "emoji"] },
  { id: "measure", label: "Measure", tools: ["price_range", "date_range", "date_price_range"] },
];

/** Palette offered for drawings: the terminal's own hues plus neutrals. */
export const SWATCHES = ["#4c8dff", "#e8edf3", "#8b98a9", "#35c98b", "#f06464", "#f2b84b", "#b98cff", "#3fc6d6"] as const;

/** Which properties mean something for a drawing type. */
export function propsFor(type: DrawingType) {
  const lineLike = !["text", "emoji"].includes(type);
  return {
    color: true,
    stroke: lineLike,
    fill: ["rect", "ellipse", "channel", "price_range", "date_range", "date_price_range"].includes(type),
    text: ["text", "callout"].includes(type),
    fontSize: ["text", "callout", "emoji"].includes(type),
    emoji: type === "emoji",
  };
}

export function defaultStyle(type: DrawingType): DrawingStyle {
  const measure = type.endsWith("range");
  return {
    color: measure ? "#4c8dff" : type === "text" || type === "callout" ? "#e8edf3" : "#4c8dff",
    width: ["trend", "ray", "extended", "arrow", "channel", "brush"].includes(type) ? 2 : 1,
    dash: "solid",
    fill: type === "channel" ? 0.08 : measure ? 0.12 : 0.1,
    font_size: type === "emoji" ? 22 : 13,
  };
}

let seq = 0;
export function newId(): string {
  seq = (seq + 1) % 1e6;
  return `d${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** "YYYY-MM-DD" (business day) to unix seconds at UTC midnight. */
export function dayToUnix(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / 1000;
}

/**
 * Maps anchor times to fractional bar indexes ("logical" positions in lightweight-charts) and back.
 * Between bars it interpolates; beyond the data it extrapolates at the typical bar spacing, so a
 * drawing that starts before the loaded range or projects into the future still has a position.
 */
export class TimeMap {
  readonly times: number[];
  private readonly step: number;

  constructor(times: number[]) {
    this.times = times;
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    this.step = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 86_400;
  }

  toLogical(t: number): number {
    const ts = this.times;
    const n = ts.length;
    if (!n) return 0;
    if (t <= ts[0]) return (t - ts[0]) / this.step;
    if (t >= ts[n - 1]) return n - 1 + (t - ts[n - 1]) / this.step;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) lo = mid; else hi = mid;
    }
    return lo + (t - ts[lo]) / (ts[hi] - ts[lo]);
  }

  toTime(logical: number): number {
    const ts = this.times;
    const n = ts.length;
    if (!n) return 0;
    if (logical <= 0) return ts[0] + logical * this.step;
    if (logical >= n - 1) return ts[n - 1] + (logical - (n - 1)) * this.step;
    const i = Math.floor(logical);
    return ts[i] + (logical - i) * (ts[i + 1] - ts[i]);
  }

  /** whole bars between two times, for measurement labels */
  barsBetween(a: number, b: number): number {
    return Math.round(Math.abs(this.toLogical(b) - this.toLogical(a)));
  }
}
