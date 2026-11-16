import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- the test drives the real webhook route end to end
import { POST } from '@/app/api/webhooks/recall/route';
import { classes, recordings, transcriptSegments } from '@/db/schema';
import { clearAiFixtures, registerAiFixture } from '@/lib/ai';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { advanceFakeBot, resetFakeRecall } from '@/lib/recall';
import { platformOn, setBeta } from '@/lib/testing';
import { reconcileScheduledBot } from './server/bot';
import { WEBHOOK_SECRET, drainAll, makeClassWorld, recallRequest } from './testing';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  setEnvForTests({ RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET, RECALL_PROVIDER: 'fake' });
});
afterAll(async () => {
  setEnvForTests(null);
  await t.close();
});
beforeEach(async () => {
  resetFakeRecall();
  clearAiFixtures();
  registerAiFixture('summaries.detect_topics', { object: { topics: [{ title: 'BFS', startSec: 0, endSec: 60 }] } });
  await platformOn();
});

const call = (req: Request) => POST(req, { params: Promise.resolve({}) });

async function recordingOf(classId: string) {
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, classId));
  if (!rec) throw new Error('no recording');
  return rec;
}

describe('Recall webhooks (review #8, #9)', () => {
  it('are accepted while recording is in beta for the teacher', async () => {
    const { cls, teacher } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    await setBeta('recording', { userIds: [teacher.userId] });
    const botId = (await recordingOf(cls.id)).recallBotId as string;
    advanceFakeBot(botId, 'joining_call');
    const res = await call(recallRequest('bot.joining_call', botId));
    expect(res.status).toBe(200);
    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('joining');
  });

  it('call_ended and done before in_call_recording still import the recording', async () => {
    const { cls } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const botId = (await recordingOf(cls.id)).recallBotId as string;
    const t0 = Date.now() - 60_000;
    advanceFakeBot(botId, 'joining_call');
    advanceFakeBot(botId, 'in_call_recording');
    advanceFakeBot(botId, 'done');
    await call(recallRequest('bot.joining_call', botId, { updatedAt: new Date(t0) }));
    await drainAll();
    // The end arrives first: we haven't seen the recording yet, so it looks like a failure …
    await call(recallRequest('bot.call_ended', botId, { updatedAt: new Date(t0 + 30_000), subCode: 'call_ended_by_host' }));
    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('failed');
    // … then `in_call_recording` (older) and `done` arrive: the recording recovers and is imported.
    await call(recallRequest('bot.in_call_recording', botId, { updatedAt: new Date(t0 + 5_000) }));
    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('processing');
    await call(recallRequest('bot.done', botId, { updatedAt: new Date(t0 + 40_000) }));
    await drainAll();
    const rec = await recordingOf(cls.id);
    expect(rec.status).toBe('done');
    const segs = await getDb().select().from(transcriptSegments).where(eq(transcriptSegments.recordingId, rec.id));
    expect(segs.length).toBeGreaterThan(0);
    const [c] = await getDb().select().from(classes).where(eq(classes.id, cls.id));
    expect(c?.status).toBe('needs_review');
  });

  it('done arriving after a failure with recording evidence in the history imports it', async () => {
    const { cls } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const botId = (await recordingOf(cls.id)).recallBotId as string;
    const t0 = Date.now() - 60_000;
    advanceFakeBot(botId, 'joining_call');
    advanceFakeBot(botId, 'in_call_recording');
    advanceFakeBot(botId, 'done');
    await call(recallRequest('bot.call_ended', botId, { updatedAt: new Date(t0 + 30_000) }));
    await drainAll();
    // History gets the recording event even though it can't move a failed recording forward by itself …
    await getDb()
      .update(recordings)
      .set({
        statusHistory: [
          ...(await recordingOf(cls.id)).statusHistory,
          { code: 'in_call_recording', subCode: null, at: new Date(t0 + 5_000).toISOString() },
        ],
      })
      .where(eq(recordings.classId, cls.id));
    // … and `done` uses it as evidence.
    await call(recallRequest('bot.done', botId, { updatedAt: new Date(t0 + 40_000) }));
    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('done');
  });
});
