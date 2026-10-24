import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { useDashboard } from "@/lib/hooks";
import { fmtCompact, fmtLevel, type QuoteType } from "@/lib/format";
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
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

// Fallback rates if dashboard FX series hasn't loaded yet
const DEFAULT_RATES: Record<string, number> = {
  EUR: 1.0,
  USD: 1.085,
  CZK: 25.20,
};

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const { preferences, updatePreferences, isAuthenticated } = useAuth();
  const { data: dashData } = useDashboard();

  // Active currency priority: user preferences > localStorage > "USD"
  const currency: DisplayCurrency = useMemo(() => {
    if (preferences?.display_currency && ["CZK", "EUR", "USD"].includes(preferences.display_currency)) {
      return preferences.display_currency;
    }
    const saved = storage.get<string>(KEYS.currency, "USD");
    return (["CZK", "EUR", "USD"].includes(saved) ? saved : "USD") as DisplayCurrency;
  }, [preferences?.display_currency]);

  const setCurrency = (c: DisplayCurrency) => {
    storage.set(KEYS.currency, c);
    if (isAuthenticated) {
      updatePreferences({ display_currency: c });
    }
  };

  // Derive exchange rates (units per 1 EUR) from dashboard snapshot FX pairs
  const rates = useMemo(() => {
    const r: Record<string, number> = { ...DEFAULT_RATES };
    const fxRows = dashData?.snapshot?.fx || [];
    const eurusd = fxRows.find((i) => i.id === "EURUSD")?.last;
    const eurczk = fxRows.find((i) => i.id === "EURCZK")?.last;

    if (eurusd && eurusd > 0) r.USD = eurusd;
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
    if (!fromRate || !toRate) return amount;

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

    const converted = convert(amount, fromCurrency, currency);
    if (converted === null) return "—";

    const formattedNum = options.compact ? fmtCompact(converted) : fmtLevel(converted, quoteType);
    if (options.showSymbol === false) return formattedNum;
    return `${formattedNum} ${currency}`;
  };

  return (
    <CurrencyContext.Provider value={{ currency, setCurrency, rates, convert, format, isConverted }}>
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
