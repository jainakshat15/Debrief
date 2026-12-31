import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { aiConnections, platformFeatures } from '@/db/schema';
import { ownAiFor } from '@/lib/ai/connections';
import { getDb } from '@/lib/db';
import { resolveEffectiveFeatures } from '@/lib/features';
import { AI_FEATURES } from '@/lib/features/catalog';
import { switchOnStarterPack } from '@/lib/features/launch';
import { createTestDb, makeTeacher, type TestDb } from '@/lib/testing';
import { connectCloudAi, connectLocalAi, listAiConnections, useAiConnection as switchTo } from './ai-connections';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(async () => {
  await getDb().delete(platformFeatures);
  await switchOnStarterPack(getDb());
});

it('while cloud AI is hidden it can’t be connected, and a saved key is neither shown nor used', async () => {
  const { user, orgId } = await makeTeacher({ features: ['scheduling'] });
  const aiOn = async () => {
    const { effective } = await resolveEffectiveFeatures({ userId: user.id, orgId });
    return AI_FEATURES.some((k) => effective.has(k));
  };
  await expect(
    connectCloudAi(user.id, { provider: 'openai', model: 'gpt-6-luna', apiKey: 'sk-1' }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND' });

  await getDb().insert(aiConnections).values({ userId: user.id, provider: 'openai', model: 'gpt-6-luna', active: true });
  expect(await listAiConnections(user.id)).toEqual([]);
  expect(await ownAiFor(user.id)).toBeNull();
  expect(await aiOn()).toBe(false);
  await expect(switchTo(user.id, 'openai')).rejects.toMatchObject({ code: 'NOT_FOUND' });

  await connectLocalAi(user.id, { runtime: 'builtin', model: 'balanced', label: 'Debrief Balanced', contextTokens: 16_384 });
  expect((await listAiConnections(user.id)).map((c) => c.provider)).toEqual(['local']);
  expect(await aiOn()).toBe(true);
});
