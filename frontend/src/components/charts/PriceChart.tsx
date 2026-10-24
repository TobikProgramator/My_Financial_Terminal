import {
  AreaSeries, BarSeries, CandlestickSeries, createChart, HistogramSeries, LineSeries, type IChartApi, type ISeriesApi,
  type MouseEventParams, type SeriesType, type Time,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtDate, fmtLevel } from "@/lib/format";
import type { Bar, QuoteType } from "@/lib/types";
import { baseOptions, CHART_COLORS } from "./theme";

/** Chart types. Candles and bars need real open/high/low data and are only offered when it exists. */
export type ChartType = "line" | "area" | "candles" | "bars";

const NO_OVERLAYS: Record<string, (number | null)[]> = {};

export const OVERLAY_COLORS: Record<string, string> = { sma20: "#e8edf3", sma50: "#4c8dff", sma200: "#8b98a9" };

/** Price / yield history with a crosshair legend (OHLC, change vs. range start, volume, overlays). */
export function PriceChart({
  bars, quoteType, type, height = 340, currency, overlays = NO_OVERLAYS, showVolume = true,
}: {
  bars: Bar[]; quoteType: QuoteType; type: ChartType; height?: number; currency?: string;
  overlays?: Record<string, (number | null)[]>; showVolume?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [hover, setHover] = useState<Bar | null>(null);
  const hasOhlc = quoteType === "price" && bars.some((b) => b.o !== null && b.h !== null && b.l !== null);
  const hasVolume = showVolume && bars.some((b) => b.v !== null);
  const effective: ChartType = (type === "candles" || type === "bars") && !hasOhlc ? "line" : type;
  const ohlcView = effective === "candles" || effective === "bars";
  const first = bars[0]?.c;
  const last = bars[bars.length - 1];
  const rising = last && first !== undefined ? last.c >= first : true;
  const byTime = useMemo(() => new Map(bars.map((b, i) => [b.t, i])), [bars]);

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, baseOptions());
    chartRef.current = chart;
    const color = rising ? CHART_COLORS.up : CHART_COLORS.down;
    const fmt = { type: "custom" as const, formatter: (p: number) => fmtLevel(p, quoteType), minMove: 0.0001 };
    let main: ISeriesApi<SeriesType>;
    if (ohlcView) {
      const ohlc = bars.filter((b) => b.o !== null && b.h !== null && b.l !== null)
        .map((b) => ({ time: b.t as Time, open: b.o!, high: b.h!, low: b.l!, close: b.c }));
      main = effective === "candles"
        ? chart.addSeries(CandlestickSeries, {
          upColor: CHART_COLORS.up, downColor: CHART_COLORS.down, borderVisible: false,
          wickUpColor: CHART_COLORS.up, wickDownColor: CHART_COLORS.down, priceFormat: fmt,
        })
        : chart.addSeries(BarSeries, { upColor: CHART_COLORS.up, downColor: CHART_COLORS.down, thinBars: false, priceFormat: fmt });
      main.setData(ohlc);
    } else if (effective === "area") {
      // a flat fill (same opacity top and bottom): reads as area without a decorative gradient
      main = chart.addSeries(AreaSeries, {
        lineColor: color, lineWidth: 2, topColor: `${color}26`, bottomColor: `${color}26`, priceLineVisible: false,
        priceFormat: fmt, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: CHART_COLORS.surface,
      });
      main.setData(bars.map((b) => ({ time: b.t as Time, value: b.c })));
    } else {
      main = chart.addSeries(LineSeries, {
        color, lineWidth: 2, priceLineVisible: false, priceFormat: fmt, crosshairMarkerRadius: 4,
        crosshairMarkerBorderColor: CHART_COLORS.surface, crosshairMarkerBorderWidth: 2,
      });
      main.setData(bars.map((b) => ({ time: b.t as Time, value: b.c })));
    }
    if (first !== undefined) {
      main.createPriceLine({ price: first, color: "#8b98a966", lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
    }
    for (const [key, vals] of Object.entries(overlays)) {
      const s = chart.addSeries(LineSeries, {
        color: OVERLAY_COLORS[key] ?? CHART_COLORS.text, lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerVisible: false, priceFormat: fmt,
      });
      s.setData(bars.flatMap((b, i) => (vals[i] === null || vals[i] === undefined ? [] : [{ time: b.t as Time, value: vals[i]! }])));
    }
    if (hasVolume) {
      const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" },
                                                    lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      main.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });
      vol.setData(bars.filter((b) => b.v !== null).map((b, i, arr) => ({
        time: b.t as Time, value: b.v!,
        color: i > 0 && b.c < arr[i - 1].c ? "#f0646440" : "#35c98b40",
      })));
    }
    chart.timeScale().fitContent();
    const onMove = (p: MouseEventParams) => {
      const i = p.time ? byTime.get(p.time as string) : undefined;
      setHover(i === undefined ? null : bars[i]);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
    };
  }, [bars, quoteType, effective, ohlcView, hasVolume, rising, first, byTime, overlays]);

  const shown = hover ?? last;
  const idx = shown ? byTime.get(shown.t) : undefined;
  const chg = shown && first !== undefined
    ? quoteType === "yield" ? (shown.c - first) * 100 : shown.c / first - 1 : null;

  return (
    <div className="relative" style={{ height }}>
      {shown && (
        <div className="num pointer-events-none absolute top-2 left-2 z-10 flex flex-wrap gap-x-3 rounded-[4px] bg-panel/90 px-1.5 py-0.5 text-[12px] text-ink-2">
          <span className="text-ink">{fmtDate(shown.t)}</span>
          {ohlcView && shown.o !== null && (
            <>
              <span>O <span className="text-ink">{fmtLevel(shown.o, quoteType)}</span></span>
              <span>H <span className="text-ink">{fmtLevel(shown.h, quoteType)}</span></span>
              <span>L <span className="text-ink">{fmtLevel(shown.l, quoteType)}</span></span>
            </>
          )}
          <span>{ohlcView ? "C" : quoteType === "yield" ? "Yield" : "Close"}{" "}
            <span className="text-ink">{fmtLevel(shown.c, quoteType)}{currency && quoteType === "price" ? ` ${currency}` : ""}</span></span>
          {chg !== null && (
            <span className={chg >= 0 ? "text-up" : "text-down"}>
              {quoteType === "yield" ? `${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(1)} bp` : `${chg >= 0 ? "+" : "−"}${Math.abs(chg * 100).toFixed(2)}%`}
              <span className="text-muted"> vs. range start</span>
            </span>
          )}
          {Object.entries(overlays).map(([k, vals]) => idx !== undefined && vals[idx] != null && (
            <span key={k}>
              <span aria-hidden className="mr-1 inline-block h-0.5 w-2.5 align-middle" style={{ background: OVERLAY_COLORS[k] }} />
              {k.replace("sma", "SMA ")} <span className="text-ink">{fmtLevel(vals[idx], quoteType)}</span>
            </span>
          ))}
          {hasVolume && shown.v !== null && <span>Vol <span className="text-ink">{fmtCompact(shown.v)}</span></span>}
        </div>
      )}
      <div ref={ref} className="absolute inset-0" aria-label="Price history chart" role="img" />
    </div>
  );
}
