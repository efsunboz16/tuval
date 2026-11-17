import { defineConfig, devices } from '@playwright/test';

const WEB_URL = 'http://localhost:3000';

// End-to-end tests run against the real stack: `docker compose up -d` must be running
// (Postgres, RustFS, Mailpit). The dev servers are started here unless already up.
// CI runs the same setup (.github/workflows/ci.yml, job e2e).
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // The dev servers compile on demand and share this machine with the browsers;
  // more parallel workers than this starves them and pages time out.
  workers: 3,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: WEB_URL,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    // Narrowest supported width (CLAUDE.md: responsive down to 360px).
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 } },
    },
  ],
  webServer: {
    command: 'pnpm --dir ../.. dev',
    url: `${WEB_URL}/api/v1/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
