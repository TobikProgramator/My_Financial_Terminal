import { describe, expect, it } from "vitest";
import { dir, fmtBp, fmtChange, fmtCompact, fmtDate, fmtLevel, fmtPct, fmtQuarter } from "./format";

describe("format", () => {
  it("formats signed percentages with a true minus sign", () => {
    expect(fmtPct(0.0123)).toBe("+1.23%");
    expect(fmtPct(-0.05, 1)).toBe("−5.0%");
    expect(fmtPct(null)).toBe("—");
  });
  it("formats yields as bp changes and levels with a % sign", () => {
    expect(fmtBp(-14.4)).toBe("−14.4 bp");
    expect(fmtChange(12, "yield")).toBe("+12.0 bp");
    expect(fmtLevel(4.05, "yield")).toBe("4.050%");
  });
  it("uses magnitude-aware precision for levels", () => {
    expect(fmtLevel(108400)).toBe("108,400");
    expect(fmtLevel(1.162)).toBe("1.162");
    expect(fmtLevel(Number.NaN)).toBe("—");
  });
  it("compacts large numbers", () => {
    expect(fmtCompact(4.54e12, "USD")).toBe("4.54T USD");
    expect(fmtCompact(882e9)).toBe("882B");
  });
  it("formats dates without timezone drift", () => {
    expect(fmtDate("2026-10-23")).toBe("23 Oct 2026");
    expect(fmtDate("2026-01-01T00:30:00")).toBe("1 Jan 2026");
    expect(fmtQuarter("2026-07-01")).toBe("Q3 2026");
  });
  it("classifies direction", () => {
    expect(dir(0.1)).toBe("up");
    expect(dir(-0.1)).toBe("down");
    expect(dir(0)).toBe("flat");
    expect(dir(undefined)).toBe("none");
  });
});
