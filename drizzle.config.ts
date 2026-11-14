import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'drizzle-kit';
import { defaultDataDir } from './src/lib/env';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

// Same default as the app (src/lib/env.ts): PGlite lives in <DATA_DIR>/pglite, outside the repository.
const dataDir = process.env.DATA_DIR ?? defaultDataDir(process.env);
const url = process.env.DATABASE_URL ?? `pglite://${join(dataDir, 'pglite')}`;
const isPglite = url.startsWith('pglite://');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/*.ts',
  out: './drizzle',
  casing: 'snake_case',
  strict: true,
  verbose: true,
  ...(isPglite
    ? { driver: 'pglite' as const, dbCredentials: { url: url.slice('pglite://'.length) || join(dataDir, 'pglite') } }
    : { dbCredentials: { url } }),
});
