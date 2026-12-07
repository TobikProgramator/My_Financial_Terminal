import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CurrencyProvider, useCurrency } from "./CurrencyContext";

const auth = {
  preferences: null as { display_currency?: string } | null,
  isAuthenticated: false,
  updatePreferences: vi.fn(),
};

vi.mock("@/features/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("@/lib/hooks", () => ({ useDashboard: () => ({ data: undefined }) }));

const wrapper = ({ children }: { children: ReactNode }) => <CurrencyProvider>{children}</CurrencyProvider>;

describe("CurrencyProvider", () => {
  beforeEach(() => {
    localStorage.clear();
    auth.preferences = null;
    auth.isAuthenticated = false;
    auth.updatePreferences = vi.fn(() => new Promise(() => {})); // never resolves: the switch must not wait on it
  });

  it("switches a guest's currency at once, without a reload", () => {
    const { result } = renderHook(() => useCurrency(), { wrapper });
    expect(result.current.currency).toBe("USD");

    act(() => result.current.setCurrency("EUR"));
    expect(result.current.currency).toBe("EUR");

    act(() => result.current.setCurrency("CZK"));
    expect(result.current.currency).toBe("CZK");
  });

  it("switches a signed-in user's currency before the preferences request returns", () => {
    auth.isAuthenticated = true;
    auth.preferences = { display_currency: "USD" };
    const { result } = renderHook(() => useCurrency(), { wrapper });

    act(() => result.current.setCurrency("CZK"));
    expect(result.current.currency).toBe("CZK");
    expect(auth.updatePreferences).toHaveBeenCalledWith({ display_currency: "CZK" });
  });

  it("follows the account's saved currency when the preferences change", () => {
    auth.isAuthenticated = true;
    auth.preferences = { display_currency: "USD" };
    const { result, rerender } = renderHook(() => useCurrency(), { wrapper });

    act(() => result.current.setCurrency("CZK"));
    auth.preferences = { display_currency: "EUR" }; // e.g. signed in elsewhere, or a different account
    rerender();
    expect(result.current.currency).toBe("EUR");
  });
});
