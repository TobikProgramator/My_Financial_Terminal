/**
 * Residential property investment arithmetic. Estimates only: no taxes, agency fees, rent growth, price
 * change or refurbishment are modelled unless the user enters them as costs.
 *
 * Definitions (annual figures unless noted):
 *   gross rent           = monthly rent x 12
 *   gross yield          = gross rent / purchase price x 100
 *   vacancy loss         = gross rent x vacancy %
 *   operating expenses   = maintenance + insurance and other recurring costs (as entered)
 *   net operating income = gross rent - vacancy loss - operating expenses            (NOI)
 *   net yield            = NOI / (purchase price + purchase costs) x 100           (before financing)
 *   mortgage principal   = purchase price - down payment
 *   monthly payment      = P r / (1 - (1 + r)^-n),  r = annual rate / 12,  n = years x 12  (P / n when r = 0)
 *   cash flow            = (NOI - 12 x monthly payment) / 12                          (monthly, after financing)
 *   initial cash         = down payment + purchase costs
 *   cash-on-cash return  = (NOI - annual debt service) / initial cash x 100
 */

export interface InvestmentInputs {
  price: number | null; // CZK
  area: number | null; // m², optional
  monthlyRent: number | null; // CZK
  downPaymentPct: number; // % of price
  ratePct: number; // annual mortgage rate, %
  termYears: number;
  vacancyPct: number; // % of gross rent lost
  maintenance: number; // CZK / year
  insuranceOther: number; // CZK / year (insurance, property tax, building fund, management... as entered)
  purchaseCosts: number; // CZK, one-off (fees, legal, valuation...)
}

export interface InvestmentResult {
  pricePerM2: number | null;
  grossAnnualRent: number;
  grossYieldPct: number;
  vacancyLoss: number;
  operatingExpenses: number;
  noi: number;
  netYieldPct: number;
  downPayment: number;
  principal: number;
  monthlyPayment: number;
  annualDebtService: number;
  monthlyCashFlow: number;
  initialCash: number;
  cashOnCashPct: number | null;
}

export type FieldErrors = Partial<Record<keyof InvestmentInputs, string>>;

export function validate(i: InvestmentInputs): FieldErrors {
  const e: FieldErrors = {};
  const nonNeg = (k: keyof InvestmentInputs, v: number) => { if (!Number.isFinite(v) || v < 0) e[k] = "Must be zero or more"; };
  if (i.price === null || !Number.isFinite(i.price) || i.price <= 0) e.price = "Enter a purchase price above zero";
  if (i.area !== null && (!Number.isFinite(i.area) || i.area <= 0)) e.area = "Floor area must be above zero, or empty";
  if (i.monthlyRent === null || !Number.isFinite(i.monthlyRent) || i.monthlyRent < 0) e.monthlyRent = "Enter the expected monthly rent";
  if (!(i.downPaymentPct >= 0 && i.downPaymentPct <= 100)) e.downPaymentPct = "Between 0 and 100%";
  if (!(i.ratePct >= 0 && i.ratePct <= 30)) e.ratePct = "Between 0 and 30%";
  if (!(Number.isInteger(i.termYears) && i.termYears >= 1 && i.termYears <= 40)) e.termYears = "Whole years, 1 to 40";
  if (!(i.vacancyPct >= 0 && i.vacancyPct <= 100)) e.vacancyPct = "Between 0 and 100%";
  nonNeg("maintenance", i.maintenance);
  nonNeg("insuranceOther", i.insuranceOther);
  nonNeg("purchaseCosts", i.purchaseCosts);
  return e;
}

/** Level monthly payment on a fully amortising loan. */
export function monthlyPayment(principal: number, annualRatePct: number, years: number): number {
  if (principal <= 0) return 0;
  const n = years * 12;
  const r = annualRatePct / 100 / 12;
  if (r === 0) return principal / n;
  return (principal * r) / (1 - (1 + r) ** -n);
}

/** Remaining balance after k monthly payments (standard amortisation). */
export function remainingBalance(principal: number, annualRatePct: number, years: number, k: number): number {
  const r = annualRatePct / 100 / 12;
  const pmt = monthlyPayment(principal, annualRatePct, years);
  if (r === 0) return Math.max(0, principal - pmt * k);
  return Math.max(0, principal * (1 + r) ** k - (pmt * ((1 + r) ** k - 1)) / r);
}

export function grossYieldPct(annualRent: number, price: number): number | null {
  return annualRent > 0 && price > 0 ? (annualRent / price) * 100 : null;
}

/** Returns null when the inputs do not validate. */
export function analyse(i: InvestmentInputs): InvestmentResult | null {
  if (Object.keys(validate(i)).length) return null;
  const price = i.price!;
  const rent = i.monthlyRent!;
  const grossAnnualRent = rent * 12;
  const vacancyLoss = grossAnnualRent * (i.vacancyPct / 100);
  const operatingExpenses = i.maintenance + i.insuranceOther;
  const noi = grossAnnualRent - vacancyLoss - operatingExpenses;
  const downPayment = price * (i.downPaymentPct / 100);
  const principal = price - downPayment;
  const pmt = monthlyPayment(principal, i.ratePct, i.termYears);
  const annualDebtService = pmt * 12;
  const initialCash = downPayment + i.purchaseCosts;
  return {
    pricePerM2: i.area ? price / i.area : null,
    grossAnnualRent,
    grossYieldPct: (grossAnnualRent / price) * 100,
    vacancyLoss,
    operatingExpenses,
    noi,
    netYieldPct: (noi / (price + i.purchaseCosts)) * 100,
    downPayment,
    principal,
    monthlyPayment: pmt,
    annualDebtService,
    monthlyCashFlow: (noi - annualDebtService) / 12,
    initialCash,
    cashOnCashPct: initialCash > 0 ? ((noi - annualDebtService) / initialCash) * 100 : null,
  };
}

export interface SensitivityRow { label: string; value: number; result: InvestmentResult | null; base: boolean }

/** Re-run the analysis with one input varied; the base case is marked. */
export function sensitivity(i: InvestmentInputs, key: "ratePct" | "monthlyRent" | "vacancyPct"): SensitivityRow[] {
  const steps: { label: string; value: number }[] =
    key === "ratePct" ? [-1, -0.5, 0, 0.5, 1, 2].map((d) => ({ label: `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d)} pp`, value: Math.max(0, i.ratePct + d) }))
    : key === "monthlyRent" ? [-20, -10, 0, 10, 20].map((d) => ({ label: `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d)}%`, value: (i.monthlyRent ?? 0) * (1 + d / 100) }))
    : [0, 5, 10, 15, 20].map((v) => ({ label: `${v}%`, value: v }));
  return steps.map((s) => ({
    label: s.label,
    value: s.value,
    result: analyse({ ...i, [key]: s.value }),
    base: key === "vacancyPct" ? s.value === i.vacancyPct : s.label.startsWith("0"),
  }));
}

export interface Driver { label: string; shock: string; cashFlowChange: number }

/** How much the monthly cash flow moves under a standard shock to each assumption, largest first. */
export function drivers(i: InvestmentInputs): Driver[] {
  const base = analyse(i);
  if (!base) return [];
  const shocks: { label: string; shock: string; apply: Partial<InvestmentInputs> }[] = [
    { label: "Mortgage rate", shock: "+1 pp", apply: { ratePct: i.ratePct + 1 } },
    { label: "Rent", shock: "−10%", apply: { monthlyRent: (i.monthlyRent ?? 0) * 0.9 } },
    { label: "Vacancy", shock: "+5 pp", apply: { vacancyPct: Math.min(100, i.vacancyPct + 5) } },
    { label: "Running costs", shock: "+20%", apply: { maintenance: i.maintenance * 1.2, insuranceOther: i.insuranceOther * 1.2 } },
    { label: "Down payment", shock: "−10 pp", apply: { downPaymentPct: Math.max(0, i.downPaymentPct - 10) } },
  ];
  return shocks
    .map((s) => ({ label: s.label, shock: s.shock, cashFlowChange: (analyse({ ...i, ...s.apply })?.monthlyCashFlow ?? base.monthlyCashFlow) - base.monthlyCashFlow }))
    .sort((a, b) => Math.abs(b.cashFlowChange) - Math.abs(a.cashFlowChange));
}
