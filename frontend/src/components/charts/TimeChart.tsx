import {
  createChart, LineSeries, LineType, type IChartApi, type MouseEventParams, type Time, type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { fmtDate } from "@/lib/format";
import { useTheme } from "@/features/theme/ThemeContext";
import { baseOptions, getChartColors } from "./theme";

export interface TimeSeriesInput {
  id: string;
  label: string;
  color: string;
  points: { t: string; v: number | null }[];
  width?: 1 | 2 | 3;
}

/**
 * Multi-series line chart on ONE axis (never dual-axis). Callers must pass series that share a unit
 * (e.g. rebased-to-100 prices, or bp changes). Includes a legend with direct labels and a crosshair
 * readout for the hovered date.
 */
export function TimeChart({
  series, height = 320, format, baseline, step = false, emphasis, ariaLabel, legend = true,
}: {
  series: TimeSeriesInput[];
  height?: number;
  format: (v: number) => string;
  baseline?: number;
  step?: boolean;
  emphasis?: string | null;
  ariaLabel: string;
  legend?: boolean;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [hoverTime, setHoverTime] = useState<string | null>(null);

  const lookup = useMemo(() => series.map((s) => new Map(s.points.map((p) => [p.t, p.v]))), [series]);
  const lastDate = useMemo(() => {
    let d = "";
    for (const s of series) for (const p of s.points) if (p.v !== null && p.t > d) d = p.t;
    return d;
  }, [series]);

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, baseOptions(isLight));
    const chartColors = getChartColors(isLight);
    chartRef.current = chart;
    series.forEach((s, idx) => {
      const dim = emphasis && emphasis !== s.id;
      const line = chart.addSeries(LineSeries, {
        color: dim ? `${s.color}55` : s.color,
        lineWidth: s.width ?? 2,
        lineType: step ? LineType.WithSteps : LineType.Simple,
        priceFormat: { type: "custom", formatter: format, minMove: 0.01 },
        lastValueVisible: !dim,
        priceLineVisible: false,
        crosshairMarkerRadius: 4,
        crosshairMarkerBorderColor: chartColors.surface,
        crosshairMarkerBorderWidth: 2,
        title: "",
      });
      line.setData(s.points.filter((p) => p.v !== null).map((p) => ({ time: toTime(p.t), value: p.v as number })));
      if (idx === 0 && baseline !== undefined) {
        line.createPriceLine({ price: baseline, color: isLight ? "#94a3b8aa" : "#8b98a966", lineWidth: 1, lineStyle: 0, axisLabelVisible: false, title: "" });
      }
    });
    chart.timeScale().fitContent();
    const onMove = (p: MouseEventParams) => setHoverTime(p.time ? fromTime(p.time) : null);
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
    };
  }, [series, format, baseline, step, emphasis, isLight]);

  const t = hoverTime ?? lastDate;
  return (
    <div>
      {legend && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 pb-1 text-[12px]" aria-label="Legend">
          <span className="num text-muted">{t ? fmtDate(t) : ""}</span>
          {series.map((s, i) => {
            const v = lookup[i].get(t);
            return (
              <span key={s.id} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: s.color }} />
                <span className="text-ink-2">{s.label}</span>
                <span className="num text-ink">{v === undefined || v === null ? "—" : format(v)}</span>
              </span>
            );
          })}
        </div>
      )}
      <div className="relative" style={{ height }}>
        <div ref={ref} className="absolute inset-0" role="img" aria-label={ariaLabel} />
      </div>
    </div>
  );
}

function toTime(t: string): Time {
  return t as Time;
}

function fromTime(t: Time): string {
  if (typeof t === "string") return t;
  if (typeof t === "number") return new Date((t as UTCTimestamp) * 1000).toISOString().slice(0, 10);
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}
