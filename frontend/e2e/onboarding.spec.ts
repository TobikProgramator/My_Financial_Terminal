import { expect, test } from "@playwright/test";

test("first launch shows the welcome screen, the tour can be started, navigated, skipped and replayed", async ({ page }) => {
  await page.goto("/");
  const welcome = page.getByTestId("welcome");
  await expect(welcome).toBeVisible();
  await expect(welcome.getByText("Learn how the financial world fits together.")).toBeVisible();
  await expect(welcome.getByRole("button", { name: "Explore dashboard" })).toBeVisible();

  await welcome.getByRole("button", { name: "Start guided tour" }).click();
  const card = page.getByTestId("tour-card");
  await expect(card).toBeVisible();
  await expect(page.getByTestId("tour-progress")).toHaveText(/Step 1 of \d+/);
  await expect(page.locator("#tour-title")).toHaveText("A cross-asset snapshot");

  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByTestId("tour-progress")).toHaveText(/Step 2 of/);
  await page.getByRole("button", { name: "Previous step" }).click();
  await expect(page.getByTestId("tour-progress")).toHaveText(/Step 1 of/);

  // keyboard navigation reaches the asset research chapter on a real asset page
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/\/asset\/NVDA$/);
  await expect(page.locator("#tour-title")).toHaveText("Researching a single asset");
  // the spotlighted element is interactive: switch range while the step is open
  await page.getByRole("radio", { name: "5Y" }).click();
  await expect(page.getByText(/5Y change/)).toBeVisible();

  await page.getByRole("button", { name: "Skip tour" }).click();
  await expect(card).toBeHidden();

  // completion state persists: no welcome, no tour after reload
  await page.reload();
  await expect(page.getByTestId("welcome")).toBeHidden();
  await expect(page.getByTestId("tour-card")).toBeHidden();

  // replay from the sidebar
  await page.getByRole("button", { name: "Replay guided tour" }).click();
  await expect(page.getByTestId("tour-progress")).toHaveText(/Step 1 of/);
  await expect(page).toHaveURL(/\/$/);
});

test("the full tour visits every chapter and can be finished", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("welcome").getByRole("button", { name: "Start guided tour" }).click();
  const chapters = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const progress = await page.getByTestId("tour-progress").textContent();
    const [cur, total] = progress!.match(/\d+/g)!.map(Number);
    chapters.add(new URL(page.url()).pathname);
    await expect(page.getByText("hasn't loaded yet")).toHaveCount(0);
    if (cur === total) {
      await page.getByRole("button", { name: "Finish tour" }).click();
      break;
    }
    await page.getByRole("button", { name: "Next step" }).click();
    await expect(page.getByTestId("tour-progress")).toHaveText(new RegExp(`Step ${cur + 1} of`));
  }
  await expect(page.getByTestId("tour-card")).toBeHidden();
  for (const p of ["/", "/asset/NVDA", "/compare", "/watchlists", "/intelligence", "/calendar", "/real-estate", "/workspace"]) {
    expect(chapters).toContain(p);
  }
  await expect(page.getByRole("button", { name: "Replay guided tour" })).toBeVisible();
});

test("explore dashboard dismisses the welcome screen and shows the demo indicator", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore dashboard" }).click();
  await expect(page.getByTestId("welcome")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Market overview" })).toBeVisible();
  await expect(page.getByText("DEMO MODE")).toBeVisible();
  await expect(page.locator("[data-tour=dash-snapshot]").getByText("S&P 500")).toBeVisible();
});
