import {
  AreaSeries, CandlestickSeries, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type MouseEventParams,
  type SeriesType, type Time,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtDate, fmtLevel } from "@/lib/format";
import type { Bar, QuoteType } from "@/lib/types";
import { baseOptions, CHART_COLORS } from "./theme";

export type ChartStyle = "area" | "candles";

/** Price / yield history with a crosshair legend (OHLC, change vs. range start, volume). */
export function PriceChart({ bars, quoteType, style, height = 340, currency }: {
  bars: Bar[]; quoteType: QuoteType; style: ChartStyle; height?: number; currency?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [hover, setHover] = useState<Bar | null>(null);
  const hasOhlc = quoteType === "price" && bars.some((b) => b.o !== null);
  const hasVolume = bars.some((b) => b.v !== null);
  const effectiveStyle = hasOhlc ? style : "area";
  const first = bars[0]?.c;
  const last = bars[bars.length - 1];
  const rising = last && first !== undefined ? last.c >= first : true;
  const byTime = useMemo(() => new Map(bars.map((b) => [b.t, b])), [bars]);

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, baseOptions());
    chartRef.current = chart;
    const color = rising ? CHART_COLORS.up : CHART_COLORS.down;
    const fmt = { type: "custom" as const, formatter: (p: number) => fmtLevel(p, quoteType), minMove: 0.0001 };
    let main: ISeriesApi<SeriesType>;
    if (effectiveStyle === "candles") {
      main = chart.addSeries(CandlestickSeries, {
        upColor: CHART_COLORS.up, downColor: CHART_COLORS.down, borderVisible: false,
        wickUpColor: CHART_COLORS.up, wickDownColor: CHART_COLORS.down, priceFormat: fmt,
      });
      main.setData(bars.filter((b) => b.o !== null).map((b) => ({ time: b.t as Time, open: b.o!, high: b.h!, low: b.l!, close: b.c })));
    } else {
      main = chart.addSeries(AreaSeries, {
        lineColor: color, lineWidth: 2, topColor: `${color}33`, bottomColor: `${color}00`,
        priceFormat: fmt, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: CHART_COLORS.surface,
        crosshairMarkerBorderWidth: 2,
      });
      main.setData(bars.map((b) => ({ time: b.t as Time, value: b.c })));
    }
    if (first !== undefined) {
      main.createPriceLine({ price: first, color: "#3a4456", lineWidth: 1, lineStyle: 2, axisLabelVisible: false,
                             title: "" });
    }
    if (hasVolume) {
      const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" },
                                                    lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      main.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.22 } });
      vol.setData(bars.filter((b) => b.v !== null).map((b, i, arr) => ({
        time: b.t as Time, value: b.v!,
        color: i > 0 && b.c < arr[i - 1].c ? "#f0525e40" : "#26c28140",
      })));
    }
    chart.timeScale().fitContent();
    const onMove = (p: MouseEventParams) => {
      setHover(p.time ? byTime.get(p.time as string) ?? null : null);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
    };
  }, [bars, quoteType, effectiveStyle, hasVolume, rising, first, byTime]);

  const shown = hover ?? last;
  const chg = shown && first !== undefined
    ? quoteType === "yield" ? (shown.c - first) * 100 : shown.c / first - 1 : null;

  return (
    <div className="relative" style={{ height }}>
      {shown && (
        <div className="num pointer-events-none absolute top-1.5 left-2 z-10 flex flex-wrap gap-x-3 text-[11px] text-ink-2">
          <span className="text-ink">{fmtDate(shown.t)}</span>
          {effectiveStyle === "candles" && shown.o !== null && (
            <>
              <span>O <span className="text-ink">{fmtLevel(shown.o, quoteType)}</span></span>
              <span>H <span className="text-ink">{fmtLevel(shown.h, quoteType)}</span></span>
              <span>L <span className="text-ink">{fmtLevel(shown.l, quoteType)}</span></span>
            </>
          )}
          <span>{effectiveStyle === "candles" ? "C" : quoteType === "yield" ? "Yield" : "Close"}{" "}
            <span className="text-ink">{fmtLevel(shown.c, quoteType)}{currency && quoteType === "price" ? ` ${currency}` : ""}</span></span>
          {chg !== null && (
            <span className={chg >= 0 ? "text-up" : "text-down"}>
              {quoteType === "yield" ? `${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(1)} bp` : `${chg >= 0 ? "+" : "−"}${Math.abs(chg * 100).toFixed(2)}%`}
              <span className="text-muted"> vs. range start</span>
            </span>
          )}
          {shown.v !== null && <span>Vol <span className="text-ink">{fmtCompact(shown.v)}</span></span>}
        </div>
      )}
      <div ref={ref} className="absolute inset-0" aria-label="Price history chart" role="img" />
    </div>
  );
}
