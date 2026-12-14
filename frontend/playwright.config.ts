import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  workers: 1,
  timeout: 210_000,
  expect: { timeout: 60_000 },
  use: {
    baseURL: process.env.HQ_BASE_URL || "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 15000,
    navigationTimeout: 30000,
    launchOptions: process.env.HQ_CHROMIUM
      ? { executablePath: process.env.HQ_CHROMIUM }
      : {},
  },
});
