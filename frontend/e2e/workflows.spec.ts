import { expect, test } from "@playwright/test";
import { skipOnboarding } from "./fixtures";

test.beforeEach(async ({ page }) => skipOnboarding(page));

test("dashboard → asset research", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-tour=dash-snapshot]").getByRole("link", { name: /NVDA/ }).click();
  await expect(page).toHaveURL(/\/asset\/NVDA$/);
  await expect(page.getByRole("heading", { name: "NVDA" })).toBeVisible();
  await expect(page.getByText("Valuation & fundamentals")).toBeVisible();
  await expect(page.getByText("P/E (TTM)")).toBeVisible();
  await page.getByRole("radio", { name: "3M" }).click();
  await expect(page.getByText(/3M change/)).toBeVisible();
  await expect(page.getByText("Chip stocks lead as AI-infrastructure demand narrative returns")).toBeVisible();
});

test("asset pages adapt to the asset class and unknown ids are handled", async ({ page }) => {
  await page.goto("/asset/US10Y");
  await expect(page.getByText("Yield history")).toBeVisible();
  await expect(page.getByText("Quoted as")).toBeVisible();
  await page.goto("/asset/BTC");
  await expect(page.getByText("Network")).toBeVisible();
  await page.goto("/asset/DOESNOTEXIST");
  await expect(page.getByText(/No instrument “DOESNOTEXIST”/)).toBeVisible();
});

test("market explorer filters and sorts", async ({ page }) => {
  await page.goto("/markets");
  await page.getByRole("radio", { name: "Crypto" }).click();
  await expect(page.getByText("4 instruments")).toBeVisible();
  await page.getByLabel("Filter instruments").fill("eth");
  await expect(page.getByText("1 instruments")).toBeVisible();
  await expect(page.getByRole("link", { name: /ETH-USD/ })).toBeVisible();
});

test("comparison: add and remove instruments, yields kept separate", async ({ page }) => {
  await page.goto("/compare?ids=SPX,XAU&range=1Y");
  await expect(page.getByText("Normalised performance (start = 100)")).toBeVisible();
  await page.getByLabel("Add instrument…").fill("bitcoin");
  await page.getByRole("option", { name: /BTC-USD/ }).click();
  await expect(page).toHaveURL(/ids=SPX,XAU,BTC/);
  await expect(page.getByText(/7-day \(crypto\) series are sampled/)).toBeVisible();
  await page.getByLabel("Add instrument…").fill("US10Y");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Yield change (basis points from start)")).toBeVisible();
  await expect(page.getByText(/Bond yields are shown separately/)).toBeVisible();
  await page.getByRole("button", { name: "Remove XAU" }).click();
  await expect(page).toHaveURL(/ids=SPX,BTC,US10Y/);
  await page.getByRole("button", { name: "Save comparison" }).click();
  await expect(page.getByText("Saved to workspace")).toBeVisible();
  await page.goto("/workspace");
  await expect(page.getByText(/SPX vs BTC vs US10Y/)).toBeVisible();
});

test("watchlists: create, add, rename, remove, delete", async ({ page }) => {
  await page.goto("/watchlists");
  await page.getByLabel("New watchlist name").fill("E2E list");
  await page.getByRole("button", { name: "Create" }).click();
  const main = page.locator("[data-tour=watchlist-main]");
  await expect(main.getByText("E2E list")).toBeVisible();
  await expect(main.getByText("This list is empty")).toBeVisible();

  await main.getByLabel("Add instrument…").fill("CEZ");
  await page.getByRole("option", { name: /CEZ/ }).click();
  await expect(main.getByRole("link", { name: /ČEZ/ })).toBeVisible();

  await main.getByRole("button", { name: "Rename watchlist" }).click();
  await main.getByLabel("Watchlist name").fill("Utilities");
  await main.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("button", { name: /Utilities/ }).first()).toBeVisible();

  await main.getByRole("button", { name: "Remove CEZ" }).click();
  await expect(main.getByText("This list is empty")).toBeVisible();

  await main.getByRole("button", { name: "Delete watchlist" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: /Utilities/ })).toHaveCount(0);
});

test("add to watchlist from an asset page persists", async ({ page }) => {
  await page.goto("/asset/SAP");
  await page.getByRole("button", { name: "Add to watchlist" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Core markets/ }).click();
  await expect(page.getByRole("button", { name: "In watchlist" })).toBeVisible();
  await page.goto("/watchlists");
  await expect(page.locator("[data-tour=watchlist-main]").getByRole("link", { name: /SAP SE/ })).toBeVisible();
});

test("intelligence separates observations, interpretation and analysis", async ({ page }) => {
  await page.goto("/intelligence?item=n-cnb-cut");
  const d = page.getByRole("dialog", { name: "Article intelligence detail" });
  await expect(d.getByRole("heading", { name: "Czech National Bank cuts repo rate by 25 bp" })).toBeVisible();
  await expect(d.getByText("Observations", { exact: true })).toBeVisible();
  await expect(d.getByText("Interpretation", { exact: true })).toBeVisible();
  await expect(d.getByText("Generated analysis")).toBeVisible();
  await expect(d.getByText(/CNB monetary-policy decision: actual 3.25%/)).toBeVisible();
  await expect(d.getByText(/no language model connected/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  await expect(page).not.toHaveURL(/item=/);
  await page.getByRole("group", { name: "Topics" }).getByRole("button", { name: /^Cryptocurrency/ }).click();
  await expect(page).toHaveURL(/topics=crypto/);
  await expect(page.getByText("Weekend crypto sell-off wipes out leveraged positions").first()).toBeVisible();
});

test("calendar shows released and upcoming events with indicator history", async ({ page }) => {
  await page.goto("/calendar");
  const table = page.locator("[data-tour=calendar-table]");
  await expect(table.getByText("FOMC rate decision")).toBeVisible();
  await expect(table.getByText(/Data as of 23 Oct 2026/)).toBeVisible();
  await page.getByRole("radio", { name: "Czechia" }).click();
  await expect(table.getByText("FOMC rate decision")).toHaveCount(0);
  await expect(table.getByText("Czech CPI (Oct)")).toBeVisible();
  await page.getByRole("button", { name: /Czech CPI inflation/ }).click();
  await expect(page).toHaveURL(/indicator=CZ_CPI/);
});

test("Czech real estate: switch metric and region", async ({ page }) => {
  await page.goto("/real-estate?view=market");
  await expect(page.getByText("Prague · Hlavní město Praha")).toBeVisible();
  await page.getByRole("radio", { name: "Price / income" }).click();
  await page.getByRole("button", { name: /^Ústí nad Labem:/ }).click();
  await expect(page).toHaveURL(/region=ULK/);
  await expect(page.getByText("Ústí nad Labem · Ústecký kraj")).toBeVisible();
  await expect(page.getByText("Not covered")).toBeVisible();
});

test("command palette search navigates", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Market overview" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search instruments, indicators, regions, or learn").fill("brno");
  await expect(page.getByRole("option", { name: /South Moravia real estate/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/real-estate\?region=JMK/);
});

test("compare opens on a preset and keeps an explicitly emptied selection empty", async ({ page }) => {
  await page.goto("/compare");
  await expect(page).toHaveURL(/ids=SPX,BRENT,BTC/);
  await expect(page.getByText("Normalised performance")).toBeVisible();
  await page.goto("/compare?ids=&range=1Y");
  await expect(page.getByText("No instruments selected")).toBeVisible();
  await page.getByRole("button", { name: "Czech assets" }).click();
  await expect(page).toHaveURL(/ids=CEZ,KOMB/);
});

test("research connects across sections: asset → macro context → indicator → instruments and news", async ({ page }) => {
  await page.goto("/asset/NVDA");
  const macro = page.getByRole("heading", { name: "Macro context" });
  await expect(macro).toBeVisible();
  await macro.locator("xpath=ancestor::section").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/calendar\?indicator=/);
  await page.goto("/asset/NVDA");
  await page.getByRole("link", { name: "All items →" }).first().click();
  await expect(page).toHaveURL(/\/intelligence\?instrument=NVDA/);
  await expect(page.getByText("Mentioning")).toBeVisible();
  await page.getByRole("button", { name: "Clear filter" }).click();
  await expect(page.getByText("Mentioning")).toBeHidden();
  await page.goto("/calendar?indicator=FED_FUNDS");
  await expect(page.getByText("Instruments in related coverage")).toBeVisible();
});

test("dashboard anomalies point to related intelligence without explaining the move", async ({ page }) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: /Mentioned in \d+ intelligence item/ }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/intelligence\?instrument=/);
});

test("asset chart: type, interval, moving averages and ranges match the data", async ({ page }) => {
  await page.goto("/asset/NVDA");
  const chart = page.locator("[data-tour=asset-chart]");
  await chart.getByLabel("Chart type").selectOption("candles");
  await chart.getByRole("button", { name: "Options" }).click();
  await page.getByRole("radio", { name: "Weekly" }).click();
  await page.getByLabel("SMA 50").check();
  await page.keyboard.press("Escape");
  await expect(chart.getByText(/weekly bars/)).toBeVisible();
  await expect(chart.getByText("SMA 50").first()).toBeVisible();
  await expect(chart.getByRole("radio", { name: "MAX" })).toBeVisible();
  // a yield has no OHLC: candles are not offered
  await page.goto("/asset/US10Y");
  await expect(page.locator("[data-tour=asset-chart]").getByLabel("Chart type")).toHaveCount(0);
});

test("compare views: price levels, relative performance and currency conversion", async ({ page }) => {
  await page.goto("/compare?ids=SPX,PX,BTC&range=1Y");
  await page.getByRole("radio", { name: "Price", exact: true }).click();
  await expect(page.getByText(/Price levels/)).toBeVisible();
  await page.getByLabel("Comparison currency").selectOption("EUR");
  await expect(page).toHaveURL(/ccy=EUR/);
  await expect(page.getByText(/Prices converted to EUR/)).toBeVisible();
  await page.getByRole("radio", { name: "Relative" }).click();
  await page.getByLabel("Benchmark").selectOption("SPX");
  await expect(page.getByText(/Relative to SPX/)).toBeVisible();
  await page.getByRole("radio", { name: "Rolling corr." }).click();
  await expect(page.getByText(/Rolling 63-day correlation/)).toBeVisible();
});

test("explorer: hide columns and save a filtered view", async ({ page }) => {
  await page.goto("/markets");
  await page.getByRole("radio", { name: "Crypto" }).click();
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByLabel("1 week").uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: "1W" })).toHaveCount(0);
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByLabel("View name").fill("Crypto only");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.goto("/markets");
  await page.getByRole("button", { name: "Views" }).click();
  await page.getByRole("button", { name: "Crypto only", exact: true }).click();
  await expect(page).toHaveURL(/class=crypto/);
});

test("overview views: movers ranks prices and yields separately", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "Movers" }).click();
  await expect(page).toHaveURL(/view=movers/);
  await expect(page.getByText("Top gainers")).toBeVisible();
  await expect(page.getByText("Yields up most")).toBeVisible();
  await page.getByRole("radio", { name: "Dashboard" }).click();
  await expect(page.getByRole("button", { name: "Customize" })).toBeVisible();
});

test("real estate: listing search without a token explains the setup and spends nothing", async ({ page }) => {
  await page.goto("/real-estate?view=search");
  await expect(page.getByText("Listings: Realitní pes · Not configured")).toBeVisible();
  await expect(page.getByText("Set the filters and search")).toBeVisible();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/Realitní pes is not configured/)).toBeVisible();
  await expect(page.getByText(/Add REALITNI_PES_API_TOKEN/)).toBeVisible();
});

test("real estate: investment calculator validates inputs and computes cash flow", async ({ page }) => {
  await page.goto("/real-estate?view=calculator&price=6000000&area=60");
  await expect(page.getByText("Complete the highlighted inputs to see results.")).toBeVisible();
  await page.getByLabel(/Expected monthly rent/).fill("22000");
  await page.getByLabel(/Mortgage rate/).fill("4.9");
  const results = page.getByRole("definition").filter({ hasText: "4.40%" });  // gross yield: 22,000 x 12 / 6,000,000
  await expect(results.first()).toBeVisible();
  await expect(page.getByText("100,000 CZK/m²")).toBeVisible();
  await expect(page.getByText("Sensitivity: mortgage rate")).toBeVisible();
  await page.getByLabel(/Purchase price/).fill("0");
  await expect(page.getByText("Enter a purchase price above zero")).toBeVisible();
});

test("real estate: housing finance explains the ARAD setup and shows nothing invented", async ({ page }) => {
  await page.goto("/real-estate?view=finance");
  await expect(page.getByText("ČNB ARAD is not connected")).toBeVisible();
  await expect(page.getByText(/CNB_ARAD_API_KEY/)).toBeVisible();
  await expect(page.getByText("Number of new housing loans")).toBeVisible();
  await expect(page.getByText("Average loan size")).toBeVisible();
});

test("intelligence feed: search, save a story and find it under Saved", async ({ page }) => {
  await page.goto("/intelligence");
  await expect(page.getByRole("list", { name: "Stories" })).toBeVisible();
  await page.getByLabel("Search headlines, excerpts and publishers").fill("crypto");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/q=crypto/);
  const row = page.getByRole("list", { name: "Stories" }).getByRole("listitem").first();
  await expect(row).toContainText(/crypto/i); // the searched list, not the one before the search
  await row.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row.getByRole("button", { name: "Unsave" })).toBeVisible();
  await page.getByRole("radio", { name: "Saved" }).click();
  await expect(page.getByRole("list", { name: "Stories" }).getByRole("listitem")).toHaveCount(1);
});

test("chart workspace: expand, draw, annotate, edit, persist and return", async ({ page }) => {
  await page.goto("/asset/XAU");
  await page.getByRole("radio", { name: "3M" }).click();
  await page.getByRole("button", { name: "Expand chart and open drawing tools" }).click();
  await expect(page).toHaveURL(/chart=expanded/);
  const workspace = page.getByRole("dialog", { name: /Chart workspace/ });
  await expect(workspace.getByRole("toolbar", { name: "Drawing tools" })).toBeVisible();
  // the range chosen before expanding is kept
  await expect(workspace.getByRole("radio", { name: "3M" })).toHaveAttribute("aria-checked", "true");

  const box = (await workspace.getByRole("img", { name: "Price history chart" }).boundingBox())!;
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;

  // trend line by dragging
  await workspace.getByRole("button", { name: "Trend line", exact: true }).click();
  await page.mouse.move(...at(0.2, 0.6));
  await page.mouse.down();
  await page.mouse.move(...at(0.45, 0.35), { steps: 6 });
  await page.mouse.up();
  await expect(workspace.getByRole("toolbar", { name: "Trend line properties" })).toBeVisible();

  // a text note placed on the chart
  await page.keyboard.press("Escape");
  await workspace.getByRole("button", { name: "Annotations tools" }).click();
  await page.getByRole("menuitemradio", { name: /^Text note/ }).click();
  await page.mouse.click(...at(0.6, 0.3));
  await page.getByLabel("Note text").fill("Watch this support level");
  await page.keyboard.press("Enter");
  await expect(workspace.getByRole("toolbar", { name: "Text note properties" })).toBeVisible();

  // an emoji marker from the picker
  await page.keyboard.press("Escape");
  await workspace.getByRole("button", { name: "Annotations tools" }).click();
  await page.getByRole("menuitemradio", { name: /^target price/ }).click();
  await page.mouse.click(...at(0.7, 0.7));
  await expect(workspace.getByRole("toolbar", { name: "Marker properties" })).toBeVisible();

  // edit: change the marker's size, then delete it and undo the deletion
  await workspace.getByLabel("Marker size").selectOption("28");
  await page.keyboard.press("Delete");
  await expect(workspace.getByRole("toolbar", { name: "Marker properties" })).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await workspace.getByRole("button", { name: /Drawings on this chart/ }).click();
  const list = page.getByRole("menu", { name: /Drawings \(3\)/ });
  await expect(list.getByText("Watch this support level")).toBeVisible();
  await expect(list.getByText(/Marker/)).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(workspace.getByText("Saved")).toBeVisible();
  const saved = await page.evaluate(async () => (await fetch("/api/workspace/charts/XAU")).json());
  expect(saved.drawings.map((d: { type: string }) => d.type)).toEqual(["trend", "text", "emoji"]);
  expect(saved.drawings[2].style.font_size).toBe(28);

  // reopening the chart restores the drawings; Escape returns to the page layout
  await page.reload();
  await expect(page.getByRole("dialog", { name: /Chart workspace/ })).toBeVisible();
  await page.getByRole("dialog", { name: /Chart workspace/ }).getByRole("button", { name: /Drawings on this chart \(3\)/ }).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/chart=expanded/);
  await expect(page.getByRole("dialog", { name: /Chart workspace/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Expand chart and open drawing tools" })).toBeFocused();
});
