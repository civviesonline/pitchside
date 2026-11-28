import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: "pwa.spec.ts",
  timeout: 60000,
  use: { ...base.use, baseURL: "http://localhost:4174" },
  webServer: {
    command: "node scripts/prepare-pwa-tests.mjs && node scripts/serve-pwa.mjs",
    url: "http://localhost:4174",
    reuseExistingServer: false,
    env: { PORT: "4174", PWA_ROOT: "artifacts/pwa-host" },
    timeout: 30000,
  },
  outputDir: "artifacts/pwa-tests",
});
