export interface TourStep {
  id: string;
  /** Route to open for this step (pathname + optional search). */
  route: string;
  /** `data-tour` attribute of the element to spotlight. Omit for a centred card. */
  target?: string;
  chapter: string;
  title: string;
  body: string;
  why?: string;
  /** Concrete thing to try while the step is open. The spotlighted element stays interactive. */
  tryIt?: string;
}

export const COMPARE_DEMO = "/compare?ids=SPX,NVDA,BTC,XAU,EURCZK,US10Y&range=1Y";

export const TOUR_STEPS: TourStep[] = [
  {
    id: "snapshot", route: "/", target: "dash-snapshot", chapter: "Market overview",
    title: "A cross-asset snapshot",
    body: "Equity indices, leading stocks, crypto, commodities, currencies and government bond yields side by side, each with its latest level, daily change and a 3-month trend line.",
    why: "Seeing every asset class at once tells you quickly whether a move is broad risk-on/risk-off or isolated to one market.",
    tryIt: "Click any row to open its research page - the tour will continue from wherever you are.",
  },
  {
    id: "cross-asset", route: "/", target: "dash-cross-asset", chapter: "Market overview",
    title: "Relative performance across horizons",
    body: "A heat-map of returns from one day to three years. Prices show % returns; bond yields show basis-point changes, because a percentage change of a yield is not an investment return.",
    why: "Short-term noise and long-term trends often disagree. Reading across a row shows whether today's move fits the bigger picture.",
  },
  {
    id: "macro", route: "/", target: "dash-macro", chapter: "Market overview",
    title: "Economy and upcoming catalysts",
    body: "Policy rates, inflation, growth and labour data for the US, euro area and Czechia, next to the scheduled releases and central-bank decisions that could move markets next.",
    why: "Rates and inflation set the discount rate for every asset; knowing what is scheduled helps explain - and anticipate - volatility.",
  },
  {
    id: "anomalies", route: "/", target: "dash-anomalies", chapter: "Market overview",
    title: "Unusual movements, detected - not written",
    body: "These signals are computed from the price data: moves of three or more standard deviations, new 52-week highs and lows, and volatility spikes.",
    why: "A short list of statistically unusual moves is a faster starting point for research than scanning hundreds of tickers.",
  },
  {
    id: "demo-label", route: "/", target: "demo-indicator", chapter: "Market overview",
    title: "Simulated data is always labelled",
    body: "This build runs on a deterministic demonstration dataset, so it works without API keys. Every simulated price, headline, statistic and property estimate carries a SIMULATED tag, and this indicator stays visible while demo data is in use.",
    why: "Data provenance is a core feature: you should always know where a number came from and how fresh it is.",
  },
  {
    id: "asset-chart", route: "/asset/NVDA", target: "asset-chart", chapter: "Asset research",
    title: "Researching a single asset",
    body: "Every instrument has a research page. The chart shows price history with volume; hovering reveals the date, OHLC and change since the start of the range.",
    tryIt: "Switch the range to 5Y, or toggle candles - the chart and the change figure update together.",
  },
  {
    id: "asset-stats", route: "/asset/NVDA", target: "asset-stats", chapter: "Asset research",
    title: "Statistics and fundamentals",
    body: "Performance by period, volatility, drawdown and beta, plus valuation for stocks. Market cap, P/E and dividend yield are derived from the latest price, so they always agree with the chart.",
    why: "Each asset class gets the metrics that make sense for it: a stock shows P/E, a crypto asset shows supply, a bond shows a yield in percent.",
  },
  {
    id: "asset-research", route: "/asset/NVDA", target: "asset-context", chapter: "Asset research",
    title: "Context: news, events, related instruments",
    body: "Intelligence items mentioning the asset, its next scheduled events (such as earnings), related instruments, your research notes and the data source with its as-of date.",
  },
  {
    id: "compare-chart", route: COMPARE_DEMO, target: "compare-chart", chapter: "Comparison",
    title: "Compare across asset classes",
    body: "Stocks, crypto, gold and a currency rebased to 100 on a common start date. The 10-year Treasury yield is plotted separately, in basis points - mixing it into the same axis would be misleading.",
    why: "Rebasing makes relative strength visible regardless of price level; the ranking over different windows shows which leadership is durable.",
    tryIt: "Add another instrument with the search box, or change the period.",
  },
  {
    id: "compare-metrics", route: COMPARE_DEMO, target: "compare-metrics", chapter: "Comparison",
    title: "Risk, return and diversification",
    body: "Total and annualised return, volatility, maximum drawdown and return per unit of risk, plus a correlation matrix of daily moves. Warnings above the table call out mixed currencies, aligned calendars and other caveats.",
    why: "Low correlation between holdings is what diversification actually means; high return with a deep drawdown may not be an attractive trade-off.",
  },
  {
    id: "watchlists", route: "/watchlists", target: "watchlist-main", chapter: "Watchlists",
    title: "Follow what matters to you",
    body: "Watchlists collect instruments from any asset class with their key metrics in one table. Two starter lists are included; they are saved in the application database.",
    tryIt: "Add an instrument with the field at the top of the list, or create a new watchlist. The star button on any asset page does the same.",
  },
  {
    id: "intelligence", route: "/intelligence?item=n-us-cpi", target: "intel-detail", chapter: "Market intelligence",
    title: "Observations, interpretation and analysis - kept apart",
    body: "Each item separates observations (computed from our stored data at read time, so they match the charts), interpretations attributed to a named source, and machine-generated analysis labelled with how it was produced. Linked instruments, indicators and events are one click away.",
    why: "Separating what happened from what someone thinks it means is essential when news, opinion and AI-generated text mix.",
  },
  {
    id: "calendar", route: "/calendar", target: "calendar-table", chapter: "Economic calendar",
    title: "What could move markets next",
    body: "Central-bank decisions, inflation, GDP and labour releases and company earnings, with previous, consensus and actual values. Surprises versus consensus are highlighted once a release is out.",
    tryIt: "Select an indicator on the right to see its full history.",
  },
  {
    id: "re-map", route: "/real-estate", target: "re-map", chapter: "Czech real estate",
    title: "Czech property markets by region",
    body: "All 14 Czech regions compared on asking price per m², rents, gross rental yield and affordability. Prague is the most expensive and has the lowest yield; regions such as Ústí nad Labem show the opposite.",
    tryIt: "Switch the map metric, or click a region to open its history.",
  },
  {
    id: "re-detail", route: "/real-estate?region=PHA", target: "re-detail", chapter: "Czech real estate",
    title: "Yield versus the cost of borrowing",
    body: "A region's price and rent history since 2016, its gross yield against the average new-mortgage rate, and the monthly payment on a typical flat relative to local wages. Values are illustrative; the panel below lists the datasets needed to make each metric real.",
    why: "When gross yield is below the mortgage rate, rental income alone does not cover financing - returns depend on price growth.",
  },
  {
    id: "workspace", route: "/workspace", target: "workspace-main", chapter: "Research workspace",
    title: "Your research workspace",
    body: "Saved comparisons, watchlists and research notes in one place, so a research thread can be picked up later. The roadmap panel lists capabilities that are planned but not yet built - nothing there is presented as working.",
    tryIt: "Write a note linked to an instrument, or open the saved comparison.",
  },
  {
    id: "done", route: "/", chapter: "Done",
    title: "You're ready to explore",
    body: "That's the tour. Use Ctrl K (or /) to jump to any instrument, indicator or region. You can replay this tour at any time from the sidebar, and reset the demo workspace under Data & sources.",
  },
];
