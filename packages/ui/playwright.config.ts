import { defineConfig, devices } from "@playwright/test";

const port = 4174;
const browser = process.env["TEST_BROWSER"]; // see CONTRIBUTING.md

// Opens every story of the built playground.
export default defineConfig({
  testDir: "browser",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: browser ? { executablePath: browser } : {},
  },
  webServer: {
    command: `pnpm exec vite preview --outDir storybook-static --host 127.0.0.1 --port ${port} --strictPort`,
    port,
  },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
});
