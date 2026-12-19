import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real API and the production build of the web app
 * against a throwaway database (name must end in "_test").
 *
 * Locally:  npx playwright install chromium   (once)
 *           npm run e2e -w @femtech/web
 * Using an installed Chrome instead: PW_CHROME_PATH=/usr/bin/google-chrome npm run e2e -w @femtech/web
 */
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? "postgresql://femtech:femtech@localhost:5432/femtech_e2e_test";
const API_PORT = 4100;
const WEB_PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
  },
  webServer: [
    {
      command: "npx tsx src/server.ts",
      cwd: "../api",
      port: API_PORT,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: E2E_DATABASE_URL,
        SERVER_SECRET: Buffer.alloc(32, 9).toString("base64"),
        CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
        PORT: String(API_PORT),
        NODE_ENV: "test",
      },
    },
    {
      command: `npx next build && npx next start --port ${WEB_PORT}`,
      port: WEB_PORT,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}`,
        NEXT_TELEMETRY_DISABLED: "1",
        // Lets e2e tests script the on-device model's reply (window.__CYCLE_FAKE_MODEL__).
        NEXT_PUBLIC_E2E_FAKE_MODEL: "1",
      },
    },
  ],
});
