import 'server-only';
import { PGlite } from '@electric-sql/pglite';
import { createPgliteHandle, setDbOverride, type Db, type DbHandle } from './client';

/**
 * Test databases: a fresh in-memory PGlite per call, with all migrations applied.
 * Migrations run once per Vitest worker into a template whose data dir is dumped and loaded into every new instance.
 */
let templatePromise: Promise<File | Blob> | null = null;

async function template(): Promise<File | Blob> {
  templatePromise ??= (async () => {
    const pg = new PGlite();
    const h = createPgliteHandle(pg);
    await h.migrate();
    const dump = await pg.dumpDataDir('none');
    await pg.close();
    return dump;
  })();
  return templatePromise;
}

export interface TestDb {
  db: Db;
  handle: DbHandle;
  /** Closes the instance and restores the previous `getDb()` routing. */
  close: () => Promise<void>;
}

/**
 * Creates a migrated PGlite database. With `{ global: true }` (default) `getDb()` returns it until `close()`.
 */
export async function createTestDb({ global = true }: { global?: boolean } = {}): Promise<TestDb> {
  const dump = await template();
  const pg = new PGlite({ loadDataDir: dump });
  await pg.waitReady;
  const handle = createPgliteHandle(pg);
  if (global) setDbOverride(handle);
  return {
    db: handle.db,
    handle,
    close: async () => {
      if (global) setDbOverride(null);
      await pg.close();
    },
  };
}
