import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/ui";
import { InvestmentCalculator } from "./realestate/Calculator";
import { HousingFinance } from "./realestate/HousingFinance";
import { MarketAnalysis } from "./realestate/MarketAnalysis";
import { Overview } from "./realestate/Overview";
import { PropertySearch } from "./realestate/PropertySearch";
import { RentalAnalysis } from "./realestate/RentalAnalysis";
import { ProviderBar } from "./realestate/shared";

const VIEWS = [
  { value: "overview", label: "Overview" }, { value: "search", label: "Property search" },
  { value: "market", label: "Market analysis" }, { value: "finance", label: "Housing finance" },
  { value: "rental", label: "Rental analysis" },
  { value: "calculator", label: "Investment calculator" },
] as const;
type ViewId = (typeof VIEWS)[number]["value"];

const INTRO: Record<ViewId, string> = {
  overview: "Official statistics and the latest retrieved listings for Czechia.",
  search: "Screen advertised sale and rental offers; open one for its details and portal links.",
  market: "Official transaction prices, price indices and mortgage rates by region and against Europe.",
  finance: "New loans for house purchase and their interest rates, from the Czech National Bank (ČNB ARAD).",
  rental: "Advertised rents against advertised prices, with an estimated gross yield where the sample allows.",
  calculator: "Cash flow and returns for a property from a listing or your own figures.",
};

export function RealEstatePage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("view");
  // a region link (search palette, intelligence) opens the market view
  const view: ViewId = VIEWS.some((v) => v.value === raw) ? raw as ViewId : params.get("region") ? "market" : "overview";
  const setView = (v: ViewId) => setParams(v === "overview" ? {} : { view: v });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="page-title">Czech real estate</h1>
          <p className="text-[12px] text-muted">{INTRO[view]}</p>
        </div>
        <div className="max-w-full overflow-x-auto">
          <Segmented label="Real estate view" value={view} options={[...VIEWS]} onChange={setView} />
        </div>
      </div>
      {view !== "market" && view !== "finance" && <ProviderBar />}
      {view === "overview" && <Overview />}
      {view === "search" && <PropertySearch />}
      {view === "market" && <MarketAnalysis />}
      {view === "finance" && <HousingFinance />}
      {view === "rental" && <RentalAnalysis />}
      {view === "calculator" && <InvestmentCalculator />}
    </div>
  );
}
