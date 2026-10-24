import type { Page } from "@playwright/test";

/** Mark onboarding as done so a test starts straight on the app. */
export async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("tsfi.onboarding.v1", JSON.stringify({ welcomed: true, status: "completed", step: 0 }));
  });
}
