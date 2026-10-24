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
  const d = page.locator("[data-tour=intel-detail]");
  await expect(d.getByText("Czech National Bank cuts repo rate by 25 bp")).toBeVisible();
  await expect(d.getByText("Observations", { exact: true })).toBeVisible();
  await expect(d.getByText("Interpretation", { exact: true })).toBeVisible();
  await expect(d.getByText("Generated analysis")).toBeVisible();
  await expect(d.getByText(/CNB monetary-policy decision: actual 3.25%/)).toBeVisible();
  await expect(d.getByText(/no language model connected/)).toBeVisible();
  await page.getByRole("radio", { name: "Crypto" }).click();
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
  await page.goto("/real-estate");
  await expect(page.getByText("Prague · Hlavní město Praha")).toBeVisible();
  await page.getByRole("radio", { name: "Gross yield" }).click();
  await page.getByRole("button", { name: /^Ústí nad Labem:/ }).click();
  await expect(page).toHaveURL(/region=ULK/);
  await expect(page.getByText("Ústí nad Labem · Ústecký kraj")).toBeVisible();
  await expect(page.getByText("What it takes to make these metrics real")).toBeVisible();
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
  await expect(page).toHaveURL(/ids=SPX,XAU,BTC/);
  await expect(page.getByText("Normalised performance")).toBeVisible();
  await page.goto("/compare?ids=&range=1Y");
  await expect(page.getByText("No instruments selected")).toBeVisible();
  await page.getByRole("button", { name: "Czech assets" }).click();
  await expect(page).toHaveURL(/ids=PX,CEZ/);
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
