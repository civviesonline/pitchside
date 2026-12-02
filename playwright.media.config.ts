import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: "media.spec.ts",
  timeout: 120000,
  expect: { timeout: 12000 },
  use: {
    ...base.use,
    baseURL: "http://localhost:4175",
    hasTouch: true,
    isMobile: true,
  },
  webServer: {
    command: "node scripts/serve-pwa.mjs",
    url: "http://localhost:4175",
    env: { PORT: "4175", PWA_ROOT: "artifacts/media-cloud" },
    reuseExistingServer: false,
  },
  outputDir: "artifacts/media-tests",
});
