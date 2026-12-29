import 'server-only';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT, PgTransaction } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from '@/db/schema';
import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';

export type Schema = typeof schema;
/** The database handle every query uses (postgres.js or PGlite underneath). */
export type Db = PgDatabase<PgQueryResultHKT, Schema>;
/** A transaction handle; also usable anywhere a `Db` is expected. */
export type Tx = PgTransaction<PgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;

export const MIGRATIONS_FOLDER = path.join(process.cwd(), 'drizzle');

interface DbHandle {
  db: Db;
  kind: 'postgres' | 'pglite';
  close: () => Promise<void>;
  migrate: () => Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __debriefDb?: DbHandle;
  __debriefDbOverride?: DbHandle | null;
};

/** Creates a handle for a PGlite instance (in memory when `dataDir` is null). */
export function createPgliteHandle(client: PGlite): DbHandle {
  const db = drizzlePglite({ client, schema, casing: 'snake_case' });
  return {
    db,
    kind: 'pglite',
    close: () => client.close(),
    migrate: () => migratePglite(db, { migrationsFolder: MIGRATIONS_FOLDER }),
  };
}

/** Creates a handle for a Postgres server through postgres.js (what production uses). */
export function createPostgresHandle(
  url: string,
  max: number,
  options: { fetch_types?: boolean } = {},
): DbHandle {
  const client = postgres(url, {
    max,
    idle_timeout: 20,
    connect_timeout: 10,
    ...options,
    prepare: false, // works with transaction-mode poolers (PgBouncer, Supabase, Neon)
    onnotice: () => undefined,
  });
  const db = drizzlePostgres({ client, schema, casing: 'snake_case' });
  // Drizzle turns off postgres.js' own date handling, so a Date inside a raw sql`` expression (no column to convert it)
  // would crash the query. Columns still send strings; those pass through.
  for (const type of [1184, 1114, 1082]) {
    client.options.serializers[type] = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
  }
  return {
    db,
    kind: 'postgres',
    close: () => client.end({ timeout: 5 }),
    migrate: () => migratePostgres(db, { migrationsFolder: MIGRATIONS_FOLDER }),
  };
}

function createHandle(): DbHandle {
  const env = getEnv();
  if (env.db.kind === 'pglite') {
    if (env.db.pgliteDir) mkdirSync(env.db.pgliteDir, { recursive: true });
    const client = new PGlite(env.db.pgliteDir ?? undefined);
    logger.info({ dataDir: env.db.pgliteDir ?? 'memory' }, 'db: using PGlite');
    return createPgliteHandle(client);
  }
  return createPostgresHandle(env.db.url, env.db.poolMax);
}

function handle(): DbHandle {
  if (globalForDb.__debriefDbOverride) return globalForDb.__debriefDbOverride;
  globalForDb.__debriefDb ??= createHandle();
  return globalForDb.__debriefDb;
}

/** The process-wide database (one pool per process; cached on globalThis to survive dev HMR). */
export function getDb(): Db {
  return handle().db;
}

export function getDbKind(): 'postgres' | 'pglite' {
  return handle().kind;
}

/** Applies pending migrations from ./drizzle. */
export async function migrateDb(): Promise<void> {
  await handle().migrate();
}

export async function closeDb(): Promise<void> {
  const h = globalForDb.__debriefDbOverride ?? globalForDb.__debriefDb;
  if (!h) return;
  await h.close();
  if (globalForDb.__debriefDbOverride === h) globalForDb.__debriefDbOverride = null;
  else globalForDb.__debriefDb = undefined;
}

/** Test helper: route `getDb()` to another handle (see `createTestDb`). Pass null to restore. */
export function setDbOverride(h: DbHandle | null): void {
  globalForDb.__debriefDbOverride = h;
}

export type { DbHandle };
