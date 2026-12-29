import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { gte, sql } from 'drizzle-orm';
import { users } from '@/db/schema';
import { createTestDb, type TestDb } from './test-db';

/** Production talks to Postgres through postgres.js; the other tests use PGlite's own driver. */
describe('the production database driver', () => {
  let t: TestDb;
  beforeAll(async () => {
    process.env.TEST_DB_DRIVER = 'postgres';
    t = await createTestDb({ global: false }).finally(() => delete process.env.TEST_DB_DRIVER);
  });
  afterAll(() => t.close());

  it('accepts a Date inside a raw expression', async () => {
    expect(t.handle.kind).toBe('postgres');
    const at = new Date('2026-12-29T15:01:32.286Z');
    const rows = await t.db
      .select({ at: sql<string>`${at}::timestamptz` })
      .from(sql`(select 1) as one`)
      .where(gte(sql`coalesce(null, ${new Date('2027-01-01T00:00:00Z')}::timestamptz)`, at));
    expect(new Date(rows[0]!.at).getTime()).toBe(at.getTime());
    await expect(t.db.select().from(users).where(gte(users.createdAt, at))).resolves.toEqual([]);
  });
});
