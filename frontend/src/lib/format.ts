import type { QuoteType } from "./types";

const nf = (min: number, max: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

export const DASH = "—";

/** Price-like level with magnitude-aware precision. */
export function fmtLevel(v: number | null | undefined, quoteType: QuoteType = "price"): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  if (quoteType === "yield") return `${nf(3, 3).format(v)}%`;
  const a = Math.abs(v);
  if (a >= 10000) return nf(0, 0).format(v);
  if (a >= 100) return nf(2, 2).format(v);
  if (a >= 10) return nf(2, 3).format(v);
  return nf(3, 4).format(v);
}

/** Signed percentage from a decimal (0.0123 -> +1.23%). */
export function fmtPct(v: number | null | undefined, digits = 2, signed = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const s = nf(digits, digits).format(Math.abs(v) * 100);
  if (!signed) return `${v < 0 ? "-" : ""}${s}%`;
  if (Math.abs(v) < 0.5 * 10 ** -(digits + 2)) return `${nf(digits, digits).format(0)}%`;
  return `${v > 0 ? "+" : "−"}${s}%`;
}

/** Signed basis points. */
export function fmtBp(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  if (Math.abs(v) < 0.05) return "0.0 bp";
  return `${v > 0 ? "+" : "−"}${nf(digits, digits).format(Math.abs(v))} bp`;
}

/** Change for a period: % for prices, bp for yields. */
export function fmtChange(v: number | null | undefined, quoteType: QuoteType, digits = 2): string {
  return quoteType === "yield" ? fmtBp(v, 1) : fmtPct(v, digits);
}

export function fmtCompact(v: number | null | undefined, currency?: string): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const a = Math.abs(v);
  const [d, s] = a >= 1e12 ? [1e12, "T"] : a >= 1e9 ? [1e9, "B"] : a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "K"] : [1, ""];
  const num = nf(0, a / d >= 100 ? 0 : a / d >= 10 ? 1 : 2).format(v / d);
  return `${num}${s}${currency ? ` ${currency}` : ""}`;
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return nf(digits, digits).format(v);
}

export function fmtInt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return nf(0, 0).format(v);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ISO date (YYYY-MM-DD or datetime) -> "23 Oct 2026" without timezone shifts. */
export function fmtDate(iso: string | null | undefined, withYear = true): string {
  if (!iso) return DASH;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  return `${fmtDate(iso)} ${iso.slice(11, 16)} UTC`;
}

export function fmtMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function fmtQuarter(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return `Q${Math.floor((m - 1) / 3) + 1} ${y}`;
}

export function fmtPeriod(iso: string, freq: "M" | "Q" | "D"): string {
  return freq === "M" ? fmtMonth(iso) : freq === "Q" ? fmtQuarter(iso) : fmtDate(iso);
}

export function fmtCzk(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return `${nf(digits, digits).format(v)} CZK`;
}

/** Direction of a change for colour + icon. */
export function dir(v: number | null | undefined): "up" | "down" | "flat" | "none" {
  if (v === null || v === undefined || !Number.isFinite(v)) return "none";
  if (Math.abs(v) < 1e-9) return "flat";
  return v > 0 ? "up" : "down";
}

export const ASSET_CLASS_LABEL: Record<string, string> = {
  index: "Index",
  equity: "Stock",
  etf: "ETF",
  crypto: "Crypto",
  commodity: "Commodity",
  fx: "FX",
  rate: "Rate",
};

export const SERIES_COLORS = ["#4c8dff", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
