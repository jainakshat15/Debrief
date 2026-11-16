import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { getAuth } from './server';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe('sign-up time zone (review, low)', () => {
  it('rejects an unknown time zone and accepts a real one', async () => {
    const body = (email: string, timeZone: string) => ({
      name: 'Zone Test',
      email,
      password: 'correct horse battery staple',
      timeZone,
    });
    await expect(getAuth().api.signUpEmail({ body: body('bad-zone@example.com', 'Mars/Olympus_Mons') })).rejects.toBeDefined();
    await expect(getAuth().api.signUpEmail({ body: body('good-zone@example.com', 'Europe/Berlin') })).resolves.toBeDefined();
  });
});
