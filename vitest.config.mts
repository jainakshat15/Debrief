import path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

/**
 * Platform/feature tests (node environment). Component tests (jsdom) live in `vitest.ui.config.ts` (agent F2);
 * when both exist, add it under `test.projects` here so `npm run test` runs both.
 */
export default defineConfig({
  resolve: {
    alias: [
      { find: /^server-only$/, replacement: path.join(root, 'tests/support/empty-module.ts') },
      { find: /^@\//, replacement: `${path.join(root, 'src')}/` },
    ],
  },
  test: {
    name: 'node',
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    exclude: ['node_modules', '.next', 'tests/e2e/**', 'src/components/**'],
    setupFiles: ['tests/support/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'forks',
    env: {
      NODE_ENV: 'test',
      AI_PROVIDER: 'fake',
      RECALL_PROVIDER: 'fake',
      EMAIL_PROVIDER: 'console',
      STORAGE_PROVIDER: 'local-fs',
      DATABASE_URL: 'pglite://memory',
      JOBS_INLINE: 'false',
      LOG_LEVEL: 'silent',
    },
    coverage: {
      provider: 'v8',
      include: ['src/lib/**', 'src/features/**/server/**'],
      reporter: ['text-summary', 'html'],
    },
  },
});
