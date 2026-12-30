import { readdirSync, existsSync } from 'node:fs';
import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

/**
 * Layering rules from docs/architecture.md, enforced with `no-restricted-imports`.
 * Only `@/` alias imports are checked; keep cross-folder imports on the alias.
 */
const featureDirs = existsSync('src/features')
  ? readdirSync('src/features', { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
  : [];

const serverLib = [
  '@/lib/db',
  '@/lib/db/*',
  '@/lib/auth/server',
  '@/lib/auth/session',
  '@/lib/ai',
  '@/lib/ai/*',
  '@/lib/recall',
  '@/lib/recall/*',
  '@/lib/storage',
  '@/lib/storage/*',
  '@/lib/email',
  '@/lib/email/*',
  '@/lib/jobs',
  '@/lib/jobs/*',
  '@/lib/notifications',
  '@/lib/notifications/*',
  '@/lib/usage',
  '@/lib/usage/*',
  '@/lib/audit',
  '@/lib/audit/*',
  '@/lib/context',
  '@/lib/context/*',
  '@/lib/env',
  '@/lib/logger',
];

/** A feature may import another feature only through its `index.ts` (`@/features/<key>`). */
const featureBoundaryBlocks = featureDirs.map((key) => ({
  files: [`src/features/${key}/**/*.{ts,tsx}`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['@/features/*/*', `!@/features/${key}/*`, '!@/features/*/client', '!@/features/*/ui'],
            message:
              'Import another feature only through its public API (`@/features/<key>`), and declare it in manifest.dependsOn.',
          },
          {
            group: ['@/app/*'],
            message: 'Features never import from app routes.',
          },
        ],
      },
    ],
  },
}));

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    },
  },
  {
    files: ['src/components/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@/features/*', '@/features/**'], message: 'UI components never import features.' },
            { group: ['@/db/*', '@/db/**'], message: 'UI components never import the database.' },
            { group: serverLib, message: 'UI components never import server-side platform code.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/lib/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/features/*', '@/features/**'],
              message:
                'lib/* never imports features; pass registries in from src/features (see docs/platform-api.md).',
            },
            { group: ['@/app/*', '@/app/**'], message: 'lib/* never imports app routes.' },
            { group: ['@/components/*', '@/components/**'], message: 'lib/* never imports UI components.' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/db/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*'],
              message: 'Schema files use relative imports so drizzle-kit can load them without path aliases.',
            },
          ],
        },
      ],
    },
  },
  ...featureBoundaryBlocks,
  {
    // A feature's index.ts is its server-safe public API: jobs, the worker, seeds and scripts import it outside
    // Next.js, where React components can't load. Components go through `<feature>/ui.ts` (or `client.ts`).
    files: ['src/features/*/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['./components/*', './components', '*.tsx'],
              allowTypeImports: true,
              message: 'Export components from the feature ui.ts (or client.ts), not from index.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.ts', 'src/worker/**/*.ts', '**/*.test.ts', '**/*.test.tsx', 'tests/**/*.ts'],
    rules: { 'no-console': 'off' },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'drizzle/**',
    '.data/**',
    '.claude/**',
    'playwright-report/**',
    'desktop/target/**',
    'desktop/gen/**',
    'test-results/**',
    'next-env.d.ts',
  ]),
]);

export default eslintConfig;
