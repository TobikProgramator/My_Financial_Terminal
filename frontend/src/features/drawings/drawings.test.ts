import { describe, expect, it } from "vitest";
import { channelOffset, distanceTo, distToSegment, handlesOf, moveHandle, thin } from "./geometry";
import { dayToUnix, defaultStyle, TimeMap, type Drawing } from "./model";

const DAY = 86_400;
const drawing = (type: Drawing["type"], points: Drawing["points"], extra: Partial<Drawing> = {}): Drawing => ({
  id: "x", type, points, style: defaultStyle(type), text: "", emoji: "", visible: true, locked: false, interval: "D", ...extra,
});

describe("TimeMap", () => {
  // Mon..Fri, then the next Mon: a weekend gap the chart does not draw
  const days = ["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-12"].map(dayToUnix);
  const map = new TimeMap(days);

  it("maps bar times to their index and back", () => {
    days.forEach((t, i) => {
      expect(map.toLogical(t)).toBeCloseTo(i);
      expect(map.toTime(i)).toBe(t);
    });
  });

  it("interpolates between bars, including across a weekend gap", () => {
    expect(map.toLogical(days[0] + DAY / 2)).toBeCloseTo(0.5);
    // Saturday sits a third of the way through the Fri -> Mon gap
    expect(map.toLogical(dayToUnix("2026-10-10"))).toBeCloseTo(4 + 1 / 3);
    expect(map.toTime(map.toLogical(dayToUnix("2026-10-10")))).toBeCloseTo(dayToUnix("2026-10-10"));
  });

  it("extrapolates beyond the data at the typical bar spacing", () => {
    expect(map.toLogical(days[0] - 2 * DAY)).toBeCloseTo(-2);
    expect(map.toLogical(days[5] + 3 * DAY)).toBeCloseTo(8);
    expect(map.toTime(-2)).toBe(days[0] - 2 * DAY);
  });

  it("keeps an anchor on the same date when the range or interval changes", () => {
    const weekly = new TimeMap(["2026-09-28", "2026-10-05", "2026-10-12"].map(dayToUnix));
    const anchor = dayToUnix("2026-10-08");
    // daily: Thursday is bar 3; weekly: 3/7 of the way from the 5th to the 12th
    expect(map.toLogical(anchor)).toBeCloseTo(3);
    expect(weekly.toLogical(anchor)).toBeCloseTo(1 + 3 / 7);
    expect(map.barsBetween(days[0], days[5])).toBe(5);
  });
});

describe("geometry", () => {
  it("measures distance to a segment", () => {
    expect(distToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
    expect(distToSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });

  it("hit-tests lines, horizontal lines and filled boxes", () => {
    const t = drawing("trend", [{ t: 0, p: 0 }, { t: 1, p: 1 }]);
    expect(distanceTo(t, [{ x: 0, y: 0 }, { x: 100, y: 100 }], { x: 50, y: 52 })).toBeLessThan(2);
    const h = drawing("hline", [{ t: 0, p: 0 }]);
    expect(distanceTo(h, [{ x: 10, y: 40 }], { x: 900, y: 43 })).toBe(3);
    const r = drawing("rect", [{ t: 0, p: 0 }, { t: 1, p: 1 }]);
    expect(distanceTo(r, [{ x: 0, y: 0 }, { x: 100, y: 100 }], { x: 50, y: 50 })).toBeLessThan(6);
    const hollow = drawing("rect", [{ t: 0, p: 0 }, { t: 1, p: 1 }], { style: { ...defaultStyle("rect"), fill: 0 } });
    expect(distanceTo(hollow, [{ x: 0, y: 0 }, { x: 100, y: 100 }], { x: 50, y: 50 })).toBe(50);
  });

  it("hit-tests notes by their rendered label box", () => {
    const n = drawing("text", [{ t: 0, p: 0 }], { text: "Entry zone" });
    const box = { x: 10, y: 10, w: 80, h: 18 };
    expect(distanceTo(n, [{ x: 10, y: 10 }], { x: 40, y: 20 }, box)).toBe(0);
    expect(distanceTo(n, [{ x: 10, y: 10 }], { x: 200, y: 20 }, box)).toBe(Infinity);
  });

  it("resizes a box from any corner", () => {
    const r = drawing("rect", [{ t: 0, p: 10 }, { t: 100, p: 20 }]);
    expect(handlesOf(r, [{ x: 0, y: 0 }, { x: 10, y: 10 }])).toHaveLength(4);
    // corner 1 is (p1.t, p0.p)
    expect(moveHandle(r, 1, { t: 150, p: 5 })).toEqual([{ t: 0, p: 5 }, { t: 150, p: 20 }]);
    expect(moveHandle(r, 3, { t: -10, p: 30 })).toEqual([{ t: -10, p: 10 }, { t: 100, p: 30 }]);
  });

  it("builds the parallel line of a channel through its third point", () => {
    const [a2, b2] = channelOffset({ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 50, y: 80 });
    expect(a2).toEqual({ x: 0, y: 130 });
    expect(b2).toEqual({ x: 100, y: 30 });
  });

  it("thins freehand samples but keeps both ends", () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 0.5, y: 0 }));
    const out = thin(pts, 2);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[49]);
    expect(out.length).toBeLessThan(15);
  });
});
