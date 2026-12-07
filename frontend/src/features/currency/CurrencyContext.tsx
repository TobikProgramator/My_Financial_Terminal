import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDashboard } from "@/lib/hooks";
import { fmtCompact, fmtLevel } from "@/lib/format";
import type { QuoteType } from "@/lib/types";
import { KEYS, storage } from "@/lib/storage";

export type DisplayCurrency = "CZK" | "EUR" | "USD";

interface CurrencyContextValue {
  currency: DisplayCurrency;
  setCurrency: (c: DisplayCurrency) => void;
  rates: Record<string, number>; // units of currency per 1 EUR
  convert: (amount: number | null | undefined, fromCurrency?: string | null, toCurrency?: DisplayCurrency) => number | null;
  format: (
    amount: number | null | undefined,
    fromCurrency?: string | null,
    quoteType?: QuoteType,
    options?: { compact?: boolean; showSymbol?: boolean }
  ) => string;
  isConverted: (fromCurrency?: string | null) => boolean;
  /** Format an instrument's price: converts only money prices, never index points, FX rates or yields. */
  formatQuote: (value: number | null | undefined, inst: QuoteLike, options?: { showSymbol?: boolean }) => string;
  /** The unit an instrument's price is shown in (display currency, native currency, "pts" or "%"). */
  quoteUnit: (inst: QuoteLike) => string;
  /** Whether this instrument's price is shown converted into the display currency. */
  quoteConverted: (inst: QuoteLike) => boolean;
}

export interface QuoteLike {
  currency: string;
  asset_class: string;
  quote_type: QuoteType;
}

/**
 * Only amounts of money convert between currencies. An index level is a number of points, an FX rate is
 * already the price of one currency in another, and a yield is a percentage: none of them is converted.
 */
export function isMoneyPrice(inst: QuoteLike): boolean {
  return inst.quote_type === "price" && inst.asset_class !== "index" && inst.asset_class !== "fx";
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

const DISPLAY_CURRENCIES: readonly string[] = ["CZK", "EUR", "USD"];

function asDisplayCurrency(value: string | null | undefined): DisplayCurrency | null {
  return value && DISPLAY_CURRENCIES.includes(value) ? (value as DisplayCurrency) : null;
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { preferences, updatePreferences, isAuthenticated } = useAuth();
  const { data: dashData } = useDashboard();

  // Active currency priority: the choice just made > the account's saved preference > localStorage > "USD".
  // The choice is held in state so a switch re-renders at once: writing localStorage alone re-renders nothing,
  // and the account preference only changes once its request returns (never, for a guest).
  const accountCurrency = asDisplayCurrency(preferences?.display_currency);
  const [chosen, setChosen] = useState<DisplayCurrency | null>(null);
  // When the account's preference changes (it saved, or another account signed in or out), it takes over again.
  const [seenAccountCurrency, setSeenAccountCurrency] = useState(accountCurrency);
  if (accountCurrency !== seenAccountCurrency) {
    setSeenAccountCurrency(accountCurrency);
    setChosen(null);
  }
  const currency: DisplayCurrency =
    chosen ?? accountCurrency ?? asDisplayCurrency(storage.get<string>(KEYS.currency, "USD")) ?? "USD";

  const setCurrency = (c: DisplayCurrency) => {
    setChosen(c);
    storage.set(KEYS.currency, c);
    if (isAuthenticated) {
      updatePreferences({ display_currency: c }).catch(() => {
        // the switch already shows; keep it for this visit even if saving it to the account failed
      });
    }
  };

  // Units per 1 EUR, from the stored FX series only. No hard-coded fallback rates: until the FX data has
  // loaded (or for a currency without an FX series) values stay in their native currency, labelled as such.
  const rates = useMemo(() => {
    const r: Record<string, number> = { EUR: 1 };
    const fxRows = dashData?.snapshot?.fx || [];
    const eurusd = fxRows.find((i) => i.id === "EURUSD")?.last;
    const eurczk = fxRows.find((i) => i.id === "EURCZK")?.last;
    const usdjpy = fxRows.find((i) => i.id === "USDJPY")?.last;
    if (eurusd && eurusd > 0) {
      r.USD = eurusd;
      if (usdjpy && usdjpy > 0) r.JPY = eurusd * usdjpy;
    }
    if (eurczk && eurczk > 0) r.CZK = eurczk;
    return r;
  }, [dashData?.snapshot?.fx]);

  const convert = (
    amount: number | null | undefined,
    fromCurrency?: string | null,
    toCurrency: DisplayCurrency = currency
  ): number | null => {
    if (amount === null || amount === undefined || Number.isNaN(amount)) return null;
    const from = (fromCurrency || "USD").toUpperCase();
    const to = toCurrency.toUpperCase();
    if (from === to) return amount;

    const fromRate = rates[from];
    const toRate = rates[to];
    if (!fromRate || !toRate) return null; // no FX series for this pair: never pretend it was converted

    // Convert: amount / (units per EUR) = EUR value; EUR value * (to units per EUR) = target value
    const inEur = amount / fromRate;
    return inEur * toRate;
  };

  const isConverted = (fromCurrency?: string | null): boolean => {
    if (!fromCurrency) return false;
    const from = fromCurrency.toUpperCase();
    return from !== currency && from in rates && currency in rates;
  };

  const format = (
    amount: number | null | undefined,
    fromCurrency?: string | null,
    quoteType: QuoteType = "price",
    options: { compact?: boolean; showSymbol?: boolean } = {}
  ): string => {
    if (amount === null || amount === undefined || Number.isNaN(amount)) return "—";
    if (quoteType === "yield") {
      return fmtLevel(amount, "yield");
    }

    // Only label a value with the display currency when it was actually converted (or already in it);
    // otherwise show it in its native currency rather than mislabelling an unconverted number.
    const native = (fromCurrency || "").toUpperCase();
    const canShowInDisplay = native === currency || isConverted(fromCurrency);
    const value = canShowInDisplay ? convert(amount, fromCurrency, currency) : amount;
    if (value === null) return "—";
    const unit = canShowInDisplay ? currency : native;

    const formattedNum = options.compact ? fmtCompact(value) : fmtLevel(value, quoteType);
    if (options.showSymbol === false || !unit) return formattedNum;
    return `${formattedNum} ${unit}`;
  };

  const quoteConverted = (inst: QuoteLike) => isMoneyPrice(inst) && isConverted(inst.currency);
  const quoteUnit = (inst: QuoteLike) =>
    inst.quote_type === "yield" ? "%" : inst.asset_class === "index" ? "pts" : quoteConverted(inst) ? currency : inst.currency;
  const formatQuote = (value: number | null | undefined, inst: QuoteLike, options: { showSymbol?: boolean } = {}) => {
    if (value === null || value === undefined || Number.isNaN(value)) return "—";
    if (inst.quote_type === "yield") return fmtLevel(value, "yield");
    if (!isMoneyPrice(inst)) {
      const n = fmtLevel(value, "price");
      return options.showSymbol === false ? n : `${n} ${quoteUnit(inst)}`;
    }
    return format(value, inst.currency, "price", { showSymbol: options.showSymbol });
  };

  return (
    <CurrencyContext.Provider value={{ currency, setCurrency, rates, convert, format, isConverted, formatQuote, quoteUnit, quoteConverted }}>
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error("useCurrency must be used within a CurrencyProvider");
  }
  return ctx;
}
