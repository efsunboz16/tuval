import { defineConfig, devices } from '@playwright/test';

const WEB_URL = 'http://localhost:3000';
const API_URL = 'http://localhost:4000';

/**
 * `E2E_SERVER=prod` tests a production build of the web app (`next build` first) instead
 * of the dev server. CI uses it: on a cold runner the dev server compiles each page on
 * first visit, slower than the assertions wait. Locally the dev server is the default.
 */
const PRODUCTION_SERVERS = process.env.E2E_SERVER === 'prod';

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
  webServer: PRODUCTION_SERVERS
    ? [
        {
          command: 'pnpm --dir ../.. --filter @tuval/api start',
          url: `${API_URL}/api/v1/health`,
          reuseExistingServer: false,
          timeout: 120_000,
        },
        {
          command: 'pnpm start',
          url: WEB_URL,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ]
    : {
        command: 'pnpm --dir ../.. dev',
        url: `${WEB_URL}/api/v1/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
