import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  use: { baseURL, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  // Runs against a production build: `npm run build` first. AI features use
  // the scripted test model (no API calls); start a reused server the same way:
  // AI_PROVIDER=fake PAYMENTS_PROVIDER=fake OTP_DELIVERY=fake MEMBER_SETUP=off npm run start
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run start", url: baseURL, reuseExistingServer: true, timeout: 60_000, env: { AI_PROVIDER: "fake", PAYMENTS_PROVIDER: "fake", OTP_DELIVERY: "fake", MEMBER_SETUP: "off" } },
});
