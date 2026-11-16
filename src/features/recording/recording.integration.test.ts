import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports -- the test drives the real webhook route end to end
import { POST } from '@/app/api/webhooks/recall/route';
import { attendance, classInvites, classTopics, classes, jobs, notifications, participants, recordings, transcriptSegments, webhookEvents } from '@/db/schema';
import { clearAiFixtures, registerAiFixture } from '@/lib/ai';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { advanceFakeBot, resetFakeRecall } from '@/lib/recall';
import { putObject, createFileRecord } from '@/lib/storage';
import { actAs, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { recordAdHocAction, sendBotNowAction, attachUploadAction, uploadNewClassAction } from './actions';
import { reconcileScheduledBot } from './server/bot';
import { syncBot } from './server/lifecycle';
import { getTeacherRecordingData } from './server/queries';
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, drainAll, makeClass, makeClassWorld, recallRequest } from './testing';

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
  registerAiFixture('summaries.detect_topics', { object: { topics: [{ title: 'BFS', startSec: 0, endSec: 60 }, { title: 'DFS', startSec: 60, endSec: 130 }] } });
  await platformOn();
  actAs(null);
});

const call = (req: Request) => POST(req, { params: Promise.resolve({}) });

async function recordingOf(classId: string) {
  const [rec] = await getDb().select().from(recordings).where(eq(recordings.classId, classId));
  if (!rec) throw new Error('no recording');
  return rec;
}
async function classRow(id: string) {
  const [c] = await getDb().select().from(classes).where(eq(classes.id, id));
  return c;
}

describe('scheduling the bot', () => {
  it('creates a scheduled bot two minutes before the class, moves it on reschedule and removes it on cancel', async () => {
    const { cls } = await makeClassWorld();
    expect(await reconcileScheduledBot(cls.id)).toBe('created');
    const rec = await recordingOf(cls.id);
    expect(rec).toMatchObject({ status: 'pending', provider: 'recall', meetingUrl: cls.meetingUrl });
    expect(rec.joinAt?.getTime()).toBe(cls.startsAt.getTime() - 120_000);
    expect(rec.recallBotId).toMatch(/^fake_bot_/);
    expect(await reconcileScheduledBot(cls.id)).toBe('unchanged');

    const later = new Date(cls.startsAt.getTime() + 3600_000);
    await getDb().update(classes).set({ startsAt: later }).where(eq(classes.id, cls.id));
    expect(await reconcileScheduledBot(cls.id)).toBe('updated');
    expect((await recordingOf(cls.id)).joinAt?.getTime()).toBe(later.getTime() - 120_000);

    await getDb().update(classes).set({ status: 'cancelled' }).where(eq(classes.id, cls.id));
    expect(await reconcileScheduledBot(cls.id)).toBe('removed');
    expect((await recordingOf(cls.id)).status).toBe('deleted');
  });

  it('does not schedule a bot when recording is off for the teacher', async () => {
    const { cls, teacher } = await makeClassWorld();
    await setTeacherFeatures(teacher.userId, ['scheduling']);
    expect(await reconcileScheduledBot(cls.id)).toBe('skipped');
  });
});

describe('Recall webhooks', () => {
  it('rejects invalid signatures and replays, accepts valid ones and dedupes duplicate deliveries', async () => {
    const { cls } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const rec = await recordingOf(cls.id);
    const botId = rec.recallBotId as string;

    const bad = await call(recallRequest('bot.joining_call', botId, { secret: `whsec_${Buffer.from('wrong-secret-wrong').toString('base64')}` }));
    expect(bad.status).toBe(401);
    const replay = await call(recallRequest('bot.joining_call', botId, { timestamp: Math.floor(Date.now() / 1000) - 3600 }));
    expect(replay.status).toBe(401);

    advanceFakeBot(botId, 'joining_call');
    const ok = await call(recallRequest('bot.joining_call', botId, { id: 'msg_dup_1' }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, data: { duplicate: false } });
    const again = await call(recallRequest('bot.joining_call', botId, { id: 'msg_dup_1' }));
    expect(await again.json()).toMatchObject({ ok: true, data: { duplicate: true } });
    const stored = await getDb().select().from(webhookEvents).where(eq(webhookEvents.externalId, 'msg_dup_1'));
    expect(stored).toHaveLength(1);
    const queued = await getDb().select().from(jobs).where(eq(jobs.name, 'recording.webhook'));
    expect(queued.filter((j) => (j.payload as { webhookEventId: string }).webhookEventId === stored[0]?.id)).toHaveLength(1);

    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('joining');
    expect((await classRow(cls.id))?.status).toBe('bot_joining');
  });

  it('drives the full lifecycle: joining → recording → processing → needs_review with transcript, participants, attendance and topics', async () => {
    const { cls, teacher, aarav } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const botId = (await recordingOf(cls.id)).recallBotId as string;

    advanceFakeBot(botId, 'in_waiting_room');
    const t0 = Date.now() - 10_000;
    // Delivered out of order: the waiting-room event arrives before the (older) joining event.
    await call(recallRequest('bot.in_waiting_room', botId, { updatedAt: new Date(t0 + 1000) }));
    await drainAll();
    await call(recallRequest('bot.joining_call', botId, { updatedAt: new Date(t0) }));
    await drainAll();
    expect((await recordingOf(cls.id)).status).toBe('waiting_room');

    advanceFakeBot(botId, 'in_call_recording');
    await call(recallRequest('bot.in_call_recording', botId));
    await drainAll();
    expect((await classRow(cls.id))?.status).toBe('recording');

    advanceFakeBot(botId, 'done');
    await call(recallRequest('bot.call_ended', botId, { subCode: 'call_ended_by_host' }));
    await drainAll();
    expect((await classRow(cls.id))?.status).toBe('processing');
    await call(recallRequest('bot.done', botId));
    await drainAll();

    const rec = await recordingOf(cls.id);
    expect(rec).toMatchObject({ status: 'done', transcriptStatus: 'done' });
    expect(rec.importedAt).not.toBeNull();
    expect((await classRow(cls.id))?.status).toBe('needs_review');
    const segs = await getDb().select().from(transcriptSegments).where(eq(transcriptSegments.recordingId, rec.id));
    expect(segs.length).toBe(10);
    const people = await getDb().select().from(participants).where(eq(participants.recordingId, rec.id));
    expect(people.map((p) => p.name).sort()).toEqual(['Aarav Patel', 'Priya Sharma', 'Sneha Iyer']);
    expect(people.find((p) => p.name === 'Aarav Patel')).toMatchObject({ studentId: aarav.studentId, matchMethod: 'name' });
    const att = await getDb().select().from(attendance).where(eq(attendance.classId, cls.id));
    expect(att).toHaveLength(2);
    expect(att.every((a) => a.source === 'ai')).toBe(true);
    const topics = await getDb().select().from(classTopics).where(eq(classTopics.classId, cls.id));
    expect(topics.map((x) => x.title)).toEqual(['BFS', 'DFS']);
    const notes = await getDb().select().from(notifications).where(and(eq(notifications.userId, teacher.userId), eq(notifications.type, 'recording.ready')));
    expect(notes).toHaveLength(1);

    // A late, out-of-order delivery doesn't move the class backwards.
    await call(recallRequest('bot.joining_call', botId));
    await drainAll();
    expect((await classRow(cls.id))?.status).toBe('needs_review');
    expect((await recordingOf(cls.id)).status).toBe('done');
  });

  it('marks the class failed with a plain reason when the bot is not let in', async () => {
    const { cls, teacher } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const botId = (await recordingOf(cls.id)).recallBotId as string;
    advanceFakeBot(botId, 'joining_call');
    await call(recallRequest('bot.joining_call', botId));
    await call(recallRequest('bot.call_ended', botId, { subCode: 'bot_kicked_from_waiting_room' }));
    await drainAll();
    const c = await classRow(cls.id);
    expect(c?.status).toBe('failed');
    expect(c?.failureReason).toMatch(/not let in/);
    actAs(teacher.user, { workspace: teacher.orgId });
    const data = await getTeacherRecordingData(await getTeacherContext(), cls.id);
    expect(data.recording).toMatchObject({ status: 'failed', joinFailure: true });

    // "Try again" sends a new bot now.
    const res = await sendBotNowAction({ classId: cls.id, meetingUrl: 'https://meet.google.com/abc-defg-hij' });
    expect(res.ok).toBe(true);
    expect((await classRow(cls.id))?.status).toBe('bot_joining');
  });

  it('skips webhook processing when recording is turned off (job completes as skipped)', async () => {
    const { cls, teacher } = await makeClassWorld();
    await reconcileScheduledBot(cls.id);
    const rec = await recordingOf(cls.id);
    await setTeacherFeatures(teacher.userId, ['scheduling']);
    const res = await call(
      recallRequest('bot.joining_call', rec.recallBotId as string, { metadata: { orgId: cls.orgId, teacherId: teacher.userId, classId: cls.id, recordingId: rec.id } }),
    );
    expect(res.status).toBe(200);
    await drainAll();
    const [job] = await getDb().select().from(jobs).where(and(eq(jobs.name, 'recording.webhook'), eq(jobs.teacherId, teacher.userId)));
    // The webhook job always runs (it re-checks the class's teacher itself) and ignores the event.
    expect(job).toMatchObject({ status: 'succeeded', result: { handled: false, reason: 'feature_off' } });
    expect((await recordingOf(cls.id)).status).toBe('pending');
  });

  it('is blocked at the platform switch (webhook route returns FEATURE_DISABLED)', async () => {
    await platformOn(['recording'], 'off');
    const res = await call(recallRequest('bot.done', 'fake_bot_0001'));
    expect(res.status).toBe(403);
    await platformOn(['recording'], 'on');
  });
});

describe('polling, record by link and uploads', () => {
  it('polling the bot (webhook backstop) reaches needs_review', async () => {
    const teacher = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await recordAdHocAction({ title: 'Extra doubt session', meetingUrl: 'https://meet.google.com/xyz-abcd-efg', batchIds: [] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const rec = await recordingOf(res.data.classId);
    expect(rec.source).toBe('link');
    advanceFakeBot(rec.recallBotId as string, 'done');
    await syncBot(rec.id);
    await drainAll();
    expect((await classRow(res.data.classId))?.status).toBe('needs_review');
  });

  it('keeps polling while the bot is processing until it reports done', async () => {
    const teacher = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await recordAdHocAction({ title: 'Polling', meetingUrl: 'https://meet.google.com/pol-ling-abc', batchIds: [] });
    if (!res.ok) throw new Error(res.error.message);
    const rec = await recordingOf(res.data.classId);
    advanceFakeBot(rec.recallBotId as string, 'call_ended');
    expect((await syncBot(rec.id)).status).toBe('processing');
    const queued = await getDb().select().from(jobs).where(and(eq(jobs.name, 'recording.sync-bot'), eq(jobs.status, 'queued')));
    expect(queued.some((j) => (j.payload as { recordingId: string }).recordingId === rec.id)).toBe(true);
  });

  it('rejects links a bot cannot join', async () => {
    const teacher = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await recordAdHocAction({ title: 'X', meetingUrl: 'https://example.com/meeting', batchIds: [] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.fieldErrors?.meetingUrl?.[0]).toMatch(/Zoom, Google Meet/);
  });

  it('transcribes an uploaded recording', async () => {
    const { cls, teacher } = await makeClassWorld({ startsInMin: -90 });
    actAs(teacher.user, { workspace: teacher.orgId });
    const created = await createFileRecord({ orgId: teacher.orgId, ownerId: teacher.userId, filename: 'class.mp4', mimeType: 'video/mp4', sizeBytes: 4, purpose: 'recording', feature: 'recording' });
    await putObject({ key: created.file.storageKey, body: new Uint8Array([1, 2, 3, 4]), contentType: 'video/mp4' });
    const res = await attachUploadAction({ classId: cls.id, fileId: created.file.id });
    expect(res.ok).toBe(true);
    await drainAll();
    const rec = await recordingOf(cls.id);
    expect(rec).toMatchObject({ status: 'done', source: 'upload', sourceFilename: 'class.mp4' });
    expect((await classRow(cls.id))?.status).toBe('needs_review');
    // uploads have no join times: attendance stays manual
    expect(await getDb().select().from(attendance).where(eq(attendance.classId, cls.id))).toHaveLength(0);
  });

  it('creates a class for an upload from the classes page (batch roster minus exclusions) and transcribes it', async () => {
    const { teacher, batchId, aarav, sneha } = await makeClassWorld();
    actAs(teacher.user, { workspace: teacher.orgId });
    const created = await createFileRecord({ orgId: teacher.orgId, ownerId: teacher.userId, filename: 'graphs_week_4.mp4', mimeType: 'video/mp4', sizeBytes: 4, purpose: 'recording', feature: 'recording' });
    await putObject({ key: created.file.storageKey, body: new Uint8Array([1, 2, 3, 4]), contentType: 'video/mp4' });
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const future = await uploadNewClassAction({ fileId: created.file.id, date: tomorrow, batchIds: [batchId] });
    expect(future.ok).toBe(false);
    if (!future.ok) expect(future.error.fieldErrors?.date).toBeTruthy();

    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const res = await uploadNewClassAction({
      fileId: created.file.id,
      date: yesterday,
      batchIds: [batchId],
      excludedStudentIds: [sneha.studentId],
    });
    if (!res.ok) throw new Error(res.error.message);
    const cls = await classRow(res.data.classId);
    expect(cls).toMatchObject({ title: 'graphs week 4', recordingSource: 'upload', teacherId: teacher.userId });
    const invites = await getDb().select().from(classInvites).where(eq(classInvites.classId, res.data.classId));
    expect(invites.map((i) => i.studentId)).toEqual([aarav.studentId]);
    await drainAll();
    expect((await classRow(res.data.classId))?.status).toBe('needs_review');

    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(other.user, { workspace: other.orgId });
    const denied = await uploadNewClassAction({ fileId: created.file.id, date: today, batchIds: [] });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('NOT_FOUND');
  });

  it('record by link keeps the batch, chapter-less class and expected students', async () => {
    const { teacher, batchId, aarav } = await makeClassWorld();
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await recordAdHocAction({ meetingUrl: 'https://meet.google.com/rec-link-now', batchIds: [batchId], excludedStudentIds: [aarav.studentId] });
    if (!res.ok) throw new Error(res.error.message);
    const cls = await classRow(res.data.classId);
    expect(cls?.title).toMatch(/^Recorded class · /);
    expect(cls?.recordingSource).toBe('link');
    const invites = await getDb().select().from(classInvites).where(eq(classInvites.classId, res.data.classId));
    expect(invites.map((i) => i.studentId)).not.toContain(aarav.studentId);
    expect((await recordingOf(res.data.classId)).source).toBe('link');
  });
});

describe('tenancy and gating', () => {
  it('another teacher cannot see or act on the class', async () => {
    const { cls } = await makeClassWorld();
    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    actAs(other.user, { workspace: other.orgId });
    await expect(getTeacherRecordingData(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const res = await sendBotNowAction({ classId: cls.id, meetingUrl: 'https://meet.google.com/abc-defg-hij' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');
  });

  it('actions are blocked when recording is off for the teacher', async () => {
    const { cls, teacher } = await makeClassWorld({ features: ['scheduling'] });
    actAs(teacher.user, { workspace: teacher.orgId });
    const res = await sendBotNowAction({ classId: cls.id, meetingUrl: 'https://meet.google.com/abc-defg-hij' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    await expect(getTeacherRecordingData(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });

  it('a second class of the same teacher keeps its own recording', async () => {
    const { teacher, batchId } = await makeClassWorld();
    const second = await makeClass(teacher, batchId, { title: 'Second' });
    expect(await reconcileScheduledBot(second.id)).toBe('created');
  });
});
