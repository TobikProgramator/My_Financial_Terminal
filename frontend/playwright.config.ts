import { defineConfig, devices } from "@playwright/test";

// The suite starts its own backend (fresh SQLite DB, port 8100) and frontend (port 5180)
// so it never touches your development data.
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5180",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    {
      command: "rm -f data/e2e.db && DATABASE_URL=sqlite:///./data/e2e.db .venv/bin/uvicorn app.main:app --port 8100",
      cwd: "../backend",
      url: "http://127.0.0.1:8100/api/health",
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: "npx vite --port 5180 --strictPort",
      env: { VITE_API_PROXY: "http://127.0.0.1:8100" },
      url: "http://127.0.0.1:5180",
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
