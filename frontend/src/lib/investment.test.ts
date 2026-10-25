import { describe, expect, it } from "vitest";
import { analyse, drivers, grossYieldPct, monthlyPayment, remainingBalance, sensitivity, validate, type InvestmentInputs } from "./investment";

const base: InvestmentInputs = {
  price: 6_000_000, area: 60, monthlyRent: 22_000, downPaymentPct: 20, ratePct: 4.9, termYears: 30,
  vacancyPct: 5, maintenance: 30_000, insuranceOther: 12_000, purchaseCosts: 100_000,
};

describe("mortgage arithmetic", () => {
  it("matches the standard annuity formula", () => {
    // 4,800,000 at 4.9% over 30 years: P r / (1 - (1+r)^-n)
    const r = 0.049 / 12;
    const expected = (4_800_000 * r) / (1 - (1 + r) ** -360);
    expect(monthlyPayment(4_800_000, 4.9, 30)).toBeCloseTo(expected, 6);
    expect(monthlyPayment(4_800_000, 4.9, 30)).toBeCloseTo(25_475, 0);
  });
  it("handles a zero rate and a zero principal", () => {
    expect(monthlyPayment(1_200_000, 0, 10)).toBe(10_000);
    expect(monthlyPayment(0, 5, 30)).toBe(0);
  });
  it("amortises to zero at the end of the term", () => {
    expect(remainingBalance(4_800_000, 4.9, 30, 360)).toBeCloseTo(0, 0);
    expect(remainingBalance(4_800_000, 4.9, 30, 0)).toBeCloseTo(4_800_000, 6);
  });
});

describe("analyse", () => {
  it("computes yields, NOI, cash flow and cash-on-cash", () => {
    const r = analyse(base)!;
    expect(r.pricePerM2).toBe(100_000);
    expect(r.grossAnnualRent).toBe(264_000);
    expect(r.grossYieldPct).toBeCloseTo(4.4, 6);
    expect(r.vacancyLoss).toBeCloseTo(13_200, 6);
    expect(r.operatingExpenses).toBe(42_000);
    expect(r.noi).toBeCloseTo(208_800, 6);
    expect(r.netYieldPct).toBeCloseTo((208_800 / 6_100_000) * 100, 6);
    expect(r.principal).toBe(4_800_000);
    expect(r.initialCash).toBe(1_300_000);
    expect(r.monthlyCashFlow).toBeCloseTo((208_800 - r.monthlyPayment * 12) / 12, 6);
    expect(r.cashOnCashPct).toBeCloseTo(((208_800 - r.annualDebtService) / 1_300_000) * 100, 6);
  });
  it("has no price per m² without an area, and no cash-on-cash without initial cash", () => {
    expect(analyse({ ...base, area: null })!.pricePerM2).toBeNull();
    expect(analyse({ ...base, downPaymentPct: 0, purchaseCosts: 0 })!.cashOnCashPct).toBeNull();
  });
  it("refuses invalid inputs instead of computing", () => {
    expect(analyse({ ...base, price: 0 })).toBeNull();
    expect(validate({ ...base, price: null }).price).toBeTruthy();
    expect(validate({ ...base, monthlyRent: -1 }).monthlyRent).toBeTruthy();
    expect(validate({ ...base, termYears: 0 }).termYears).toBeTruthy();
    expect(validate({ ...base, downPaymentPct: 120 }).downPaymentPct).toBeTruthy();
    expect(validate({ ...base, maintenance: -5 }).maintenance).toBeTruthy();
    expect(validate(base)).toEqual({});
  });
  it("gross yield needs positive inputs", () => {
    expect(grossYieldPct(240_000, 6_000_000)).toBeCloseTo(4, 9);
    expect(grossYieldPct(0, 6_000_000)).toBeNull();
    expect(grossYieldPct(240_000, 0)).toBeNull();
  });
});

describe("sensitivity", () => {
  it("varies one input and marks the base case", () => {
    const rate = sensitivity(base, "ratePct");
    expect(rate.map((x) => x.value)).toEqual([3.9, 4.4, 4.9, 5.4, 5.9, 6.9].map((v) => expect.closeTo(v, 9)) as unknown as number[]);
    expect(rate.filter((x) => x.base)).toHaveLength(1);
    const payments = rate.map((x) => x.result!.monthlyPayment);
    expect([...payments].sort((a, b) => a - b)).toEqual(payments); // higher rate, higher payment
    const rent = sensitivity(base, "monthlyRent");
    expect(rent[0].value).toBeCloseTo(17_600, 6);
    expect(rent.find((x) => x.base)!.result!.monthlyCashFlow).toBeCloseTo(analyse(base)!.monthlyCashFlow, 9);
    const vac = sensitivity(base, "vacancyPct");
    expect(vac.find((x) => x.base)!.value).toBe(5);
  });
  it("ranks the assumptions that move cash flow most", () => {
    const d = drivers(base);
    expect(d).toHaveLength(5);
    for (let k = 1; k < d.length; k++) expect(Math.abs(d[k - 1].cashFlowChange)).toBeGreaterThanOrEqual(Math.abs(d[k].cashFlowChange));
    expect(d.find((x) => x.label === "Mortgage rate")!.cashFlowChange).toBeLessThan(0);
  });
});
