import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4387";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
    reducedMotion: "no-preference",
    timezoneId: "America/Los_Angeles",
    locale: "zh-CN",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4387",
    url: baseURL,
    reuseExistingServer: false,
  },
});
