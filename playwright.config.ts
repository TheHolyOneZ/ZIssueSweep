import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.ZIS_E2E_PORT ?? 1430);

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1440, height: 900 },
    colorScheme: "dark",
    trace: "retain-on-failure",
    launchOptions: process.env.ZIS_CHROMIUM ? { executablePath: process.env.ZIS_CHROMIUM } : undefined,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `pnpm dev --port ${port} --bypass-lock`,
    url: `http://localhost:${port}`,
    env: { ZIS_VITE_CACHE: "node_modules/.vite-e2e" },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
