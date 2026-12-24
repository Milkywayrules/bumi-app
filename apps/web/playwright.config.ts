import { defineConfig, devices } from "@playwright/test";

const port = 4173;
const apiPort = 3100;
// While you work, start both once and the tests begin at once.
const reuseExistingServer = !process.env["CI"];
// A computer that cannot download the browser of Playwright can use its own Chromium.
const browser = process.env["TEST_BROWSER"];

// Tests the built files, the same that a person gets.
export default defineConfig({
  testDir: "browser",
  forbidOnly: Boolean(process.env["CI"]),
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    launchOptions: browser ? { executablePath: browser } : {},
  },
  webServer: [
    {
      // The real server with a database of its own, see apps/server/test/serve.ts.
      command: `node ../server/test/serve.ts http://127.0.0.1:${port} ${apiPort}`,
      port: apiPort,
      reuseExistingServer,
      timeout: 120_000,
      // So that it can take its database away.
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    },
    {
      command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
      port,
      reuseExistingServer,
      env: { API_URL: `http://127.0.0.1:${apiPort}` },
    },
  ],
  projects: [
    {
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 740 }, colorScheme: "light" },
    },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, colorScheme: "dark" },
    },
  ],
});
