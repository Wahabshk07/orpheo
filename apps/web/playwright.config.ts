import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const apiURL = process.env.PLAYWRIGHT_API_URL ?? "http://127.0.0.1:4000";
const artistURL = process.env.PLAYWRIGHT_ARTIST_URL ?? "http://127.0.0.1:3001";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // The API shares one CI database and Redis adapter across both browser projects.
  // Serial execution avoids cross-project room/session contention and flaky socket timeouts.
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "pnpm --filter @orpheo/api start",
      url: `${apiURL}/api/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // Bind all interfaces so CI (127.0.0.1) and local (localhost) health checks both work.
      command: "pnpm --filter @orpheo/web exec next start --port 3000 --hostname 0.0.0.0",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // The Artist Portal is a separate Next.js app and must be exercised independently.
      command: "pnpm --filter @orpheo/artist-web exec next start --port 3001 --hostname 0.0.0.0",
      url: artistURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
