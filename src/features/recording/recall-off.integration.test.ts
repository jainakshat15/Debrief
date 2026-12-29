import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { classes, jobs, recordings, transcriptSegments } from '@/db/schema';
// eslint-disable-next-line no-restricted-imports -- the test drives the real routes end to end
import { POST as webhook } from '@/app/api/webhooks/recall/route';
import { loadAssistantToolsFor } from '@/features/registry';
import { createClass } from '@/features/scheduling';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { getRecall } from '@/lib/recall';
import { createFileRecord, putObject } from '@/lib/storage';
import { actAs, platformOn } from '@/lib/testing';
import { attachUploadAction, recordAdHocAction, resyncBotAction, sendBotNowAction, stopBotAction } from './actions';
import { reconcileScheduledBot } from './server/bot';
import { drainAll, makeClassWorld, recallRequest, WEBHOOK_SECRET } from './testing';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn();
});
afterAll(() => t.close());
afterEach(() => setEnvForTests(null));

describe('without a Recall API key', () => {
  it('refuses every bot action, tool and webhook', async () => {
    const { teacher, cls } = await makeClassWorld();
    actAs(teacher.user);
    setEnvForTests({ RECALL_PROVIDER: '', RECALL_WEBHOOK_SECRET: WEBHOOK_SECRET });
    const meetingUrl = 'https://meet.google.com/abc-defg-hij';
    for (const r of [
      await sendBotNowAction({ classId: cls.id, meetingUrl }),
      await stopBotAction({ classId: cls.id }),
      await resyncBotAction({ classId: cls.id }),
      await recordAdHocAction({ meetingUrl }),
    ])
      expect(r).toMatchObject({ ok: false, error: { code: 'FEATURE_DISABLED' } });
    expect(() => getRecall()).toThrow(/not available/);
    const tools = await loadAssistantToolsFor(new Set(['scheduling', 'recording']));
    expect(tools.map((x) => x.name)).toContain('recording_class_status');
    expect(tools.map((x) => x.name)).not.toContain('recording_send_bot_now');
    expect((await webhook(recallRequest('bot.done', 'bot_1'), { params: Promise.resolve({}) })).status).toBe(404);
  });

  it('keeps an uploaded recording, without inventing a transcript', async () => {
    const { teacher, cls } = await makeClassWorld({ startsInMin: -90 });
    actAs(teacher.user, { workspace: teacher.orgId });
    setEnvForTests({ RECALL_PROVIDER: '' });
    const { file } = await createFileRecord({ orgId: teacher.orgId, ownerId: teacher.userId, filename: 'class.mp4', mimeType: 'video/mp4', sizeBytes: 4, purpose: 'recording', feature: 'recording' });
    await putObject({ key: file.storageKey, body: new Uint8Array([1, 2, 3, 4]), contentType: 'video/mp4' });
    expect(await attachUploadAction({ classId: cls.id, fileId: file.id })).toMatchObject({ ok: true });
    await drainAll();
    const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, cls.id));
    expect(rec).toMatchObject({ status: 'done', source: 'upload', transcriptStatus: 'pending' });
    expect(await getDb().select().from(transcriptSegments).where(eq(transcriptSegments.recordingId, rec!.id))).toEqual([]);
  });

  it('schedules classes without a bot, and forgets bots from before', async () => {
    const { teacher, cls, aarav } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    actAs(teacher.user);
    setEnvForTests({ RECALL_PROVIDER: '' });
    await reconcileScheduledBot(cls.id);
    const [old] = await getDb().select().from(recordings).where(eq(recordings.classId, cls.id));
    expect(old?.status).toBe('deleted');

    await getDb().delete(jobs);
    await createClass(await getTeacherContext(), {
      title: 'No bot here',
      studentIds: [aarav.studentId],
      date: '2030-03-04',
      time: '10:00',
      durationMin: 45,
      meetingUrl: 'https://meet.google.com/xyz-defg-hij',
    });
    const [made] = await getDb().select().from(classes).where(eq(classes.title, 'No bot here'));
    expect(made).toMatchObject({ recordingSource: null, meetingPlatform: 'google_meet' });
    expect((await getDb().select().from(jobs)).filter((j) => j.name === 'recording.schedule-bot')).toEqual([]);
  });
});
