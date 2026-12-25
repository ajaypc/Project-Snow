import { defineConfig } from "@playwright/test";

/** Browser tests against a running local copy. See tests/browser/README.md. */
export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: true,
  workers: Number(process.env.BROWSER_WORKERS ?? 2),
  // One test opens every page in a person's menu, about 35 of them.
  timeout: 20 * 60_000,
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" } },
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["html", { open: "never", outputFolder: "test-results/report" }]],
  outputDir: "test-results/runs",
  use: {
    baseURL: process.env.BROWSER_TEST_URL ?? "http://localhost:3000",
    // The Chrome already on this computer. CI installs Playwright's own.
    channel: process.env.CI ? undefined : "chrome",
    viewport: { width: 1280, height: 900 },
    screenshot: "only-on-failure",
    navigationTimeout: 60_000,
  },
});
