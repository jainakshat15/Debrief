import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { platformFeatures } from '@/db/schema';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { AI_FEATURES, isComingSoon } from './catalog';
import { FEATURE_KEYS } from './keys';
import { switchOnStarterPack } from './launch';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

describe('a new database', () => {
  it('starts with the free features on and AI features coming soon, and keeps later choices', async () => {
    const db = getDb();
    expect(await switchOnStarterPack(db)).toBe(FEATURE_KEYS.length - AI_FEATURES.length);
    const rows = await db.select().from(platformFeatures);
    expect(rows.every((r) => r.status === 'on' && r.monthlyPricePaise === 0)).toBe(true);
    expect(rows.some((r) => (AI_FEATURES as readonly string[]).includes(r.key))).toBe(false);

    await db.update(platformFeatures).set({ status: 'off' });
    expect(await switchOnStarterPack(db)).toBe(0);
    expect((await db.select().from(platformFeatures)).every((r) => r.status === 'off')).toBe(true);
  });

  it('shows only AI features as coming soon', () => {
    expect(isComingSoon('summaries', 'platform_off')).toBe(true);
    expect(isComingSoon('assistant', 'not_in_beta')).toBe(true);
    expect(isComingSoon('summaries', 'institute_blocked')).toBe(false);
    expect(isComingSoon('summaries', null)).toBe(false);
    expect(isComingSoon('quizzes', 'platform_off')).toBe(false);
  });
});
