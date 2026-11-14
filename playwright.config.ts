import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a production build on PGlite with fake AI/Recall/email providers.
 * `npm run test:e2e` builds, seeds a fresh database (.data/e2e) and starts the app on port 3100.
 */
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

const serverEnv = {
  NODE_ENV: 'production',
  APP_URL: baseURL,
  NEXT_PUBLIC_APP_URL: baseURL,
  DATABASE_URL: 'pglite://.data/e2e',
  BETTER_AUTH_SECRET: 'e2e-only-secret-not-for-production-use-0123456789',
  CRON_SECRET: 'e2e-cron-secret-0123456789',
  AI_PROVIDER: 'fake',
  RECALL_PROVIDER: 'fake',
  EMAIL_PROVIDER: 'console',
  AUTH_REQUIRE_EMAIL_VERIFICATION: 'false',
  // Every spec signs in; the per-IP sign-in limit would trip a full run from one machine.
  AUTH_RATE_LIMIT: 'false',
  LOG_LEVEL: 'warn',
};

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Fresh PGlite directory → build → seed demo data → start the production server.
    command: [
      `node -e "require('fs').rmSync('.data/e2e',{recursive:true,force:true})"`,
      'npm run build',
      'npm run db:seed',
      `npm start -- -p ${PORT}`,
    ].join(' && '),
    url: `${baseURL}/api/health`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: serverEnv,
  },
});
