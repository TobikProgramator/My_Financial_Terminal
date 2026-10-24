import { ColorType, CrosshairMode, type DeepPartial, type ChartOptions, LineStyle } from "lightweight-charts";

export const CHART_COLORS = {
  surface: "#10141b",
  grid: "#171d27",
  axis: "#2b3444",
  text: "#6f7a8a",
  crosshair: "#5b6577",
  up: "#26c281",
  down: "#f0525e",
  accent: "#f0a83a",
};

/** Shared options: recessive solid hairline grid, muted axis text, crosshair on hover. */
export function baseOptions(): DeepPartial<ChartOptions> {
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: CHART_COLORS.surface },
      textColor: CHART_COLORS.text,
      fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
      fontSize: 10.5,
      // Attribution for lightweight-charts (Apache-2.0 NOTICE) is given as a visible link in the app
      // footer instead of the in-chart logo, which would overlap data.
      attributionLogo: false,
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { color: CHART_COLORS.grid, style: LineStyle.Solid },
    },
    rightPriceScale: { borderColor: CHART_COLORS.axis, scaleMargins: { top: 0.08, bottom: 0.08 } },
    timeScale: { borderColor: CHART_COLORS.axis, rightOffset: 2, fixLeftEdge: true, fixRightEdge: true,
                 lockVisibleTimeRangeOnResize: true },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: CHART_COLORS.crosshair, width: 1, style: LineStyle.Solid, labelBackgroundColor: "#262e3c" },
      horzLine: { color: CHART_COLORS.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#262e3c" },
    },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  };
}
