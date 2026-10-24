import { ColorType, CrosshairMode, type DeepPartial, type ChartOptions, LineStyle } from "lightweight-charts";

export const CHART_COLORS = {
  surface: "#131a23",
  grid: "#1c2633",
  axis: "#263241",
  text: "#8b98a9",
  crosshair: "#8b98a9",
  up: "#35c98b",
  down: "#f06464",
  accent: "#4c8dff",
};

/** Shared options: recessive solid hairline grid, muted axis text, crosshair on hover. */
export function baseOptions(): DeepPartial<ChartOptions> {
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: CHART_COLORS.surface },
      textColor: CHART_COLORS.text,
      fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
      fontSize: 11,
      // Attribution for lightweight-charts (Apache-2.0 NOTICE) is given as a visible link in the app
      // footer instead of the in-chart logo, which would overlap data.
      attributionLogo: false,
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { color: CHART_COLORS.grid, style: LineStyle.Solid },
    },
    rightPriceScale: { borderColor: CHART_COLORS.axis, scaleMargins: { top: 0.08, bottom: 0.08 }, minimumWidth: 64 },
    timeScale: { borderColor: CHART_COLORS.axis, rightOffset: 2, fixLeftEdge: true, fixRightEdge: true,
                 lockVisibleTimeRangeOnResize: true },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: CHART_COLORS.crosshair, width: 1, style: LineStyle.Solid, labelBackgroundColor: "#1b2430" },
      horzLine: { color: CHART_COLORS.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#1b2430" },
    },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  };
}
