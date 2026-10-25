import { ColorType, CrosshairMode, type DeepPartial, type ChartOptions, LineStyle } from "lightweight-charts";

export function getChartColors(isLight: boolean = false) {
  if (isLight) {
    return {
      surface: "#ffffff",
      grid: "#f0f2f5",
      axis: "#e2e6eb",
      text: "#526071",
      crosshair: "#64748b",
      up: "#16a34a",
      down: "#dc2626",
      accent: "#2563eb",
      labelBg: "#edf0f5",
      ink: "#0f172a",
      muted: "#64748b",
    };
  }
  return {
    surface: "#0a0e15",
    grid: "#121923",
    axis: "#1a222d",
    text: "#8b98a9",
    crosshair: "#8b98a9",
    up: "#35c98b",
    down: "#f06464",
    accent: "#4c8dff",
    labelBg: "#101620",
    ink: "#e8edf3",
    muted: "#8b98a9",
  };
}

export const CHART_COLORS = getChartColors(false);

/** Shared options: recessive solid hairline grid, muted axis text, crosshair on hover. */
export function baseOptions(isLight: boolean = false): DeepPartial<ChartOptions> {
  const colors = getChartColors(isLight);
  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: colors.surface },
      textColor: colors.text,
      fontFamily: "'Geist Variable', 'Inter Variable', system-ui, -apple-system, sans-serif",
      fontSize: 11,
      // Attribution for lightweight-charts (Apache-2.0 NOTICE) is given as a visible link in the app
      // footer instead of the in-chart logo, which would overlap data.
      attributionLogo: false,
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { color: colors.grid, style: LineStyle.Solid },
    },
    rightPriceScale: { borderColor: colors.axis, scaleMargins: { top: 0.08, bottom: 0.08 }, minimumWidth: 64 },
    timeScale: { borderColor: colors.axis, rightOffset: 2, fixLeftEdge: true, fixRightEdge: true,
                 lockVisibleTimeRangeOnResize: true },
    crosshair: {
      mode: CrosshairMode.Magnet,
      vertLine: { color: colors.crosshair, width: 1, style: LineStyle.Solid, labelBackgroundColor: colors.labelBg },
      horzLine: { color: colors.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: colors.labelBg },
    },
    handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
  };
}
