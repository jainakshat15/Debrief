import { defineConfig } from 'vitest/config';

/**
 * Root config: runs both test projects with `npm run test`.
 * - vitest.node.config.mts — platform and feature server tests (`*.test.ts`, node, PGlite)
 * - vitest.ui.config.mts    — component tests (`*.test.tsx`, jsdom)
 */
export default defineConfig({
  test: {
    projects: ['vitest.node.config.mts', 'vitest.ui.config.mts'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**', 'src/features/**/server/**', 'src/components/**'],
      reporter: ['text-summary', 'html'],
    },
  },
});
