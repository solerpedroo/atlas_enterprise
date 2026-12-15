import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 12000 },
  reporter: "list",
  use: {
    baseURL: "http://localhost:" + process.env.ATLAS_PORT,
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
});
