import type { Meta, Provenance } from "./types";

/**
 * The three data states the interface distinguishes. LIVE is only ever used for sources that are
 * genuinely real time; end-of-day and periodic official statistics are labelled as such.
 */
export type DataMode = "simulated" | "live" | "delayed" | "eod" | "periodic";

export const MODE_LABEL: Record<DataMode, string> = {
  simulated: "Simulated",
  live: "Live",
  delayed: "Delayed",
  eod: "End of day",
  periodic: "Official · periodic",
};

export const MODE_HELP: Record<DataMode, string> = {
  simulated: "Generated demonstration data - not real market data.",
  live: "Real-time data from the source.",
  delayed: "Real data published with a delay by the source.",
  eod: "Real data, one observation per day after the close or fixing. Not real time.",
  periodic: "Official statistics released monthly or quarterly, and revised over time.",
};

export function modeOf(p: { is_demo: boolean; freshness: string | null } | null | undefined): DataMode {
  if (!p || p.is_demo) return "simulated";
  if (p.freshness === "realtime") return "live";
  if (p.freshness === "delayed") return "delayed";
  if (p.freshness === "periodic") return "periodic";
  return "eod";
}

/** Look up a source row by id (from /api/meta) and describe its mode. */
export function sourceMode(meta: Meta | undefined, sourceId: string | null | undefined) {
  const s = meta?.sources.find((x) => x.id === sourceId);
  const mode = modeOf(s ? { is_demo: s.is_demo, freshness: s.freshness } : null);
  return { mode, name: s?.name ?? "Unknown source", label: MODE_LABEL[mode] };
}

export function provenanceMode(p: Provenance | null | undefined): DataMode {
  return modeOf(p ? { is_demo: p.is_demo, freshness: p.freshness } : null);
}
