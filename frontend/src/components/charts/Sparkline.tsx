import { CHART_COLORS } from "./theme";

/** Tiny trend line. Colour reflects direction over the window (first vs. last point). */
export function Sparkline({ values, width = 84, height = 24, color, invert = false }: {
  values: (number | null)[] | null | undefined; width?: number; height?: number; color?: string; invert?: boolean;
}) {
  const v = (values ?? []).filter((x): x is number => x !== null && Number.isFinite(x));
  if (v.length < 2) return <span className="inline-block text-[11px] text-muted" style={{ width }}>—</span>;
  const min = Math.min(...v);
  const max = Math.max(...v);
  const span = max - min || 1;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 2 - ((y - min) / span) * (height - 4)).toFixed(1)}`);
  const rising = v[v.length - 1] >= v[0];
  const c = color ?? ((rising !== invert) ? CHART_COLORS.up : CHART_COLORS.down);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="block">
      <polyline points={pts.join(" ")} fill="none" stroke={c} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
