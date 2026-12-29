import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a production build on PGlite with fake AI/Recall/email providers.
 *
 *   npm run test:e2e                      # build, seed a fresh database, start the app on a free port, run every spec
 *   PW_CHANNEL=chrome npm run test:e2e    # use the installed Google Chrome instead of Playwright's bundled Chromium
 *   E2E_SKIP_BUILD=1 npm run test:e2e     # reuse the existing .next build (faster local reruns)
 *   E2E_BASE_URL=http://localhost:3100 npx playwright test   # run against an app you started yourself
 *
 * Every run gets a fresh data directory (PGlite + local files) in the OS temp folder and a free port, so runs never
 * share state and never collide with a dev server. The port and directory are chosen once in the runner process and
 * handed to the workers through the environment (Playwright re-evaluates this file in every worker).
 *
 * Projects:
 * - `desktop` and `phone` run every `*.spec.ts` in parallel.
 * - `global` runs `*.global.spec.ts` afterwards, one at a time: those specs flip platform-wide switches (a feature off
 *   for everyone) that would break specs running beside them.
 */
function freePort(): number {
  const script =
    "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}

const external = process.env.E2E_BASE_URL;
if (!external && !process.env.E2E_PORT) process.env.E2E_PORT = String(freePort());
if (!external && !process.env.E2E_DATA_DIR) {
  process.env.E2E_DATA_DIR = path.join(os.tmpdir(), `debrief-e2e-${Date.now().toString(36)}`);
}

const baseURL = external ?? `http://localhost:${process.env.E2E_PORT}`;
const dataDir = process.env.E2E_DATA_DIR ?? path.join(os.tmpdir(), 'debrief-e2e');
const channel = process.env.PW_CHANNEL || undefined;

const serverEnv = {
  NODE_ENV: 'production',
  APP_URL: baseURL,
  NEXT_PUBLIC_APP_URL: baseURL,
  DATA_DIR: dataDir,
  DATABASE_URL: `pglite://${path.join(dataDir, 'pglite')}`,
  BETTER_AUTH_SECRET: 'e2e-only-secret-not-for-production-use-0123456789',
  CRON_SECRET: 'e2e-cron-secret-0123456789',
  AI_PROVIDER: 'fake',
  RECALL_PROVIDER: 'fake',
  STORAGE_PROVIDER: '', // not the local-fs of a developer's .env.local, which production refuses
  EMAIL_PROVIDER: 'console',
  AUTH_REQUIRE_EMAIL_VERIFICATION: 'false',
  // Every spec signs in; the per-IP sign-in limit would trip a full run from one machine.
  AUTH_RATE_LIMIT: 'false',
  LOG_LEVEL: 'warn',
};

const build = process.env.E2E_SKIP_BUILD ? [] : ['npm run build'];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : process.env.CI ? 2 : 4,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    navigationTimeout: 45_000,
    actionTimeout: 20_000,
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /\.global\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], channel },
    },
    {
      name: 'phone',
      testIgnore: /\.global\.spec\.ts$/,
      use: { ...devices['Pixel 7'], channel },
    },
    {
      name: 'global',
      testMatch: /\.global\.spec\.ts$/,
      dependencies: ['desktop', 'phone'],
      fullyParallel: false,
      workers: 1,
      use: { ...devices['Desktop Chrome'], channel },
    },
  ],
  webServer: external
    ? undefined
    : {
        // Build → seed the fresh data directory → start the production server. The server keeps idle connections
        // longer than Playwright's request client does, so a reused keep-alive socket is never closed mid-request
        // (Node's 5 s default caused rare ECONNRESETs in polling specs).
        command: [...build, 'npm run db:seed', 'npm start -- --keepAliveTimeout 75000'].join(' && '),
        url: `${baseURL}/api/health`,
        timeout: 600_000,
        reuseExistingServer: false,
        stdout: 'ignore',
        stderr: 'pipe',
        env: { ...serverEnv, PORT: process.env.E2E_PORT ?? '3100' },
      },
});
