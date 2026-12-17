import { defineConfig, devices } from "@playwright/test";

// Runs against the real stack: API + worker + Vite dev server, backed by the
// Postgres/Redis/storage from compose.yaml. Locally, already-running dev
// servers are reused.
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      // API and media worker together (the worker has no port to wait on).
      command:
        "pnpm --filter @tessera/api exec sh -c 'tsx --env-file-if-exists=.env src/worker.ts & exec tsx --env-file-if-exists=.env src/server.ts'",
      url: "http://localhost:3000/readyz",
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
    {
      command: "pnpm --filter @tessera/web exec vite --port 5173 --strictPort",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env.CI,
    },
  ],
});
