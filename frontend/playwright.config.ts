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
      // Real providers are switched off so journeys run on the deterministic demo dataset, offline.
      command: "rm -f data/e2e.db && DATABASE_URL=sqlite:///./data/e2e.db ENABLE_CNB_FX=false ENABLE_ECB=false " +
        "ENABLE_TREASURY=false ENABLE_COINGECKO=false ENABLE_EUROSTAT=false ENABLE_FRED=false ENABLE_LICENSED_INDICES=false ENABLE_PSE=false ENABLE_SEC=false DEMO_DATA=true TWELVE_DATA_API_KEY= " +
        "ENABLE_CNB_RATES=false ENABLE_BUNDESBANK=false ENABLE_CZSO=false ENABLE_PRESS=false ALPHA_VANTAGE_API_KEY= " +
        // never spend the developer's Realitní pes quota from tests
        "REALITNI_PES_API_TOKEN= CNB_ARAD_API_KEY= FINNHUB_API_KEY= NEWS_REFRESH_MINUTES=0 " +
        ".venv/bin/uvicorn app.main:app --port 8100",
      cwd: "../backend",
      url: "http://127.0.0.1:8100/api/health",
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: "npx vite --port 5180 --strictPort --host 127.0.0.1",
      env: { VITE_API_PROXY: "http://127.0.0.1:8100" },
      url: "http://127.0.0.1:5180",
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
