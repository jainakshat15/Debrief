import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const url = process.env.DATABASE_URL ?? 'pglite://.data/pglite';
const isPglite = url.startsWith('pglite://');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/*.ts',
  out: './drizzle',
  casing: 'snake_case',
  strict: true,
  verbose: true,
  ...(isPglite
    ? { driver: 'pglite' as const, dbCredentials: { url: url.slice('pglite://'.length) || '.data/pglite' } }
    : { dbCredentials: { url } }),
});
