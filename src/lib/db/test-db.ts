import 'server-only';
import { createServer, type AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { createPgliteHandle, createPostgresHandle, setDbOverride, type Db, type DbHandle } from './client';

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

const READY_AND_IDLE = Buffer.from([0x5a, 0, 0, 0, 5, 0x49]); // 'Z', length 5, 'I'

/**
 * Puts a PGlite behind a local Postgres port, so tests can go through postgres.js, the driver production uses
 * (`npm run test:postgres`). PGlite's own driver is more forgiving: it accepts a Date where postgres.js throws.
 */
async function overPostgresDriver(pg: PGlite): Promise<DbHandle> {
  // PGlite is one session, so a connection keeps it until its query or transaction is over (ReadyForQuery, idle).
  let turn: Promise<void> = Promise.resolve();
  const server = createServer((socket) => {
    let release: (() => void) | null = null;
    const takeTurn = async () => {
      if (release) return;
      const before = turn;
      turn = new Promise((resolve) => (release = resolve));
      await before;
    };
    const endTurn = () => {
      release?.();
      release = null;
    };
    socket.on('close', endTurn);
    let pending: Buffer = Buffer.alloc(0);
    let started = false;
    let work: Promise<void> = Promise.resolve();
    socket.on('error', () => undefined);
    socket.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      // Only whole messages go to the database: [type byte, except in the first message][length][body].
      let end = 0;
      for (;;) {
        const head = started ? 1 : 0;
        if (pending.length < end + head + 4) break;
        const next = end + head + pending.readInt32BE(end + head);
        if (pending.length < next) break;
        end = next;
        started = true;
      }
      if (end === 0) return;
      const messages = Uint8Array.from(pending.subarray(0, end));
      pending = pending.subarray(end);
      if (messages[0] === 0x58) return void socket.end(); // Terminate
      work = work
        .then(async () => {
          await takeTurn();
          const reply = await pg.execProtocolRaw(messages);
          if (Buffer.from(reply.slice(-6)).equals(READY_AND_IDLE)) endTurn();
          if (!socket.destroyed) socket.write(reply);
        })
        .catch((err: unknown) => {
          socket.destroy(err instanceof Error ? err : undefined);
        });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const handle = createPostgresHandle(`postgres://postgres:postgres@127.0.0.1:${port}/postgres`, 1, {
    fetch_types: false, // looked up on a second connection, in the middle of the first one’s query
  });
  return {
    ...handle,
    close: async () => {
      await handle.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/**
 * Creates a migrated PGlite database. With `{ global: true }` (default) `getDb()` returns it until `close()`.
 */
export async function createTestDb({ global = true }: { global?: boolean } = {}): Promise<TestDb> {
  const dump = await template();
  const pg = new PGlite({ loadDataDir: dump });
  await pg.waitReady;
  const viaPostgres = process.env.TEST_DB_DRIVER === 'postgres';
  const handle = viaPostgres ? await overPostgresDriver(pg) : createPgliteHandle(pg);
  if (global) setDbOverride(handle);
  return {
    db: handle.db,
    handle,
    close: async () => {
      if (global) setDbOverride(null);
      if (viaPostgres) await handle.close();
      await pg.close();
    },
  };
}
