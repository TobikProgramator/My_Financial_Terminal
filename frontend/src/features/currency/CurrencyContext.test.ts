import { describe, expect, it } from "vitest";
import { isMoneyPrice } from "./CurrencyContext";

describe("isMoneyPrice", () => {
  it("converts only amounts of money", () => {
    expect(isMoneyPrice({ currency: "USD", asset_class: "equity", quote_type: "price" })).toBe(true);
    expect(isMoneyPrice({ currency: "USD", asset_class: "commodity", quote_type: "price" })).toBe(true);
    // index points, exchange rates and yields are never converted into another currency
    expect(isMoneyPrice({ currency: "JPY", asset_class: "index", quote_type: "price" })).toBe(false);
    expect(isMoneyPrice({ currency: "CZK", asset_class: "fx", quote_type: "price" })).toBe(false);
    expect(isMoneyPrice({ currency: "USD", asset_class: "rate", quote_type: "yield" })).toBe(false);
  });
});
