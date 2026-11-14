import 'server-only';
import { sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from './client';

export { closeDb, getDb, getDbKind, migrateDb, type Db, type Tx } from './client';
export * from './scoped';

/**
 * Runs `fn` in a transaction. Pass an existing `Db`/`Tx` to nest (savepoint). Every multi-step write uses this.
 */
export async function withTransaction<T>(fn: (tx: Tx) => Promise<T>, db: Db = getDb()): Promise<T> {
  return db.transaction(fn);
}

/** Cheap connectivity check for /api/health. */
export async function pingDb(db: Db = getDb()): Promise<boolean> {
  await db.execute(sql`select 1`);
  return true;
}
