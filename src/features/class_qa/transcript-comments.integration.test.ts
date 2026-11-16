import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classBatches, classSummaries, notifications, transcriptSegments } from '@/db/schema';
import { openClassChat } from '@/features/messaging';
// eslint-disable-next-line no-restricted-imports -- messaging's conversation detail (test reads the class chat cards)
import { getConversation } from '@/features/messaging/server/conversations';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { setEnvForTests } from '@/lib/env';
import { resetFakeRecall } from '@/lib/recall';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
// eslint-disable-next-line no-restricted-imports -- test helpers of the recording family
import { ALL_RECORDING_FEATURES, WEBHOOK_SECRET, recordedClass, shareClass } from '@/features/recording/testing';
import { addCommentAction, answerQuestionAction, askQuestionAction, deleteCommentAction } from './actions';
import { classChatCards, threadsForStudentClass, threadsForTeacherClass } from './server/comments';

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
  await platformOn();
  actAs(null);
});

const FEATURES = [...ALL_RECORDING_FEATURES, 'messaging' as const];

async function world() {
  const w = await recordedClass({ features: FEATURES });
  const lines = await getDb()
    .select({ id: transcriptSegments.id, startSec: transcriptSegments.startSec })
    .from(transcriptSegments)
    .where(eq(transcriptSegments.classId, w.cls.id))
    .orderBy(asc(transcriptSegments.seq));
  return { ...w, line: lines[2] as { id: string; startSec: number }, other: lines[4] as { id: string; startSec: number } };
}

const notified = (userId: string, type: string) =>
  getDb().select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, type)));

describe('per-line transcript comments', () => {
  it('teacher starts a shared thread, a student replies once the summary is shared, people are notified', async () => {
    const { cls, teacher, aarav, sneha, line, batchId } = await world();

    actAs(teacher.user, { workspace: teacher.orgId });
    const first = await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'This bug was on the mid-term.' });
    expect(first.ok).toBe(true);

    // Not shared yet: students can't read or write.
    actAs(aarav.user);
    expect(await threadsForStudentClass(await getStudentContext(), cls.id)).toEqual({ canComment: false, threads: {} });
    const early = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'Hi' });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.error.code).toBe('CONFLICT');

    await shareClass(cls, [batchId]);
    const seen = await threadsForStudentClass(await getStudentContext(), cls.id);
    expect(seen.canComment).toBe(true);
    expect(seen.threads[line.id]?.map((c) => c.body)).toEqual(['This bug was on the mid-term.']);
    expect(seen.threads[line.id]?.[0]).toMatchObject({ byTeacher: true, mine: false, canDelete: false });

    const reply = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'I had this bug too.' });
    expect(reply.ok).toBe(true);
    expect(await notified(teacher.userId, 'class_qa.commented')).toHaveLength(1);

    // Sneha (same batch) reads the thread; her reply notifies Aarav, who wrote in it before.
    actAs(sneha.user);
    expect((await threadsForStudentClass(await getStudentContext(), cls.id)).threads[line.id]).toHaveLength(2);
    await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'Same here.' });
    expect(await notified(aarav.userId, 'class_qa.comment_reply')).toHaveLength(1);

    // The teacher's reply notifies the students in the thread.
    actAs(teacher.user, { workspace: teacher.orgId });
    await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'Re-read it before Thursday.' });
    expect(await notified(sneha.userId, 'class_qa.comment_reply')).toHaveLength(1);
    const threads = await threadsForTeacherClass(await getTeacherContext(), cls.id);
    expect(threads[line.id]?.map((c) => c.author)).toEqual(['Priya Sharma', 'Aarav Patel', 'Sneha Iyer', 'Priya Sharma']);
    expect(threads[line.id]?.every((c) => c.canDelete)).toBe(true);
  });

  it('students outside the shared batches see nothing; students delete only their own comments', async () => {
    const { cls, teacher, aarav, line, batchId } = await world();
    const outsider = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Kabir Singh' });
    await getDb().insert(classBatches).values({ classId: cls.id, batchId: outsider.batchId, orgId: teacher.orgId });
    await shareClass(cls, [batchId]);

    actAs(outsider.user);
    expect(await threadsForStudentClass(await getStudentContext(), cls.id)).toEqual({ canComment: false, threads: {} });
    const res = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'Can I?' });
    expect(res.ok).toBe(false);

    actAs(aarav.user);
    const mine = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'Mine' });
    actAs(teacher.user, { workspace: teacher.orgId });
    const theirs = await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'Teacher' });
    actAs(aarav.user);
    const denied = await deleteCommentAction({ as: 'student', commentId: theirs.ok ? theirs.data.id : '' });
    expect(denied.ok).toBe(false);
    expect((await deleteCommentAction({ as: 'student', commentId: mine.ok ? mine.data.id : '' })).ok).toBe(true);
  });

  it('rejects a line of another class and validates the comment', async () => {
    const a = await world();
    const b = await world();
    actAs(a.teacher.user, { workspace: a.teacher.orgId });
    const res = await addCommentAction({ as: 'teacher', classId: a.cls.id, segmentId: b.line.id, body: 'Wrong line' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');
    const empty = await addCommentAction({ as: 'teacher', classId: a.cls.id, segmentId: a.line.id, body: '  ' });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.fieldErrors?.body?.[0]).toMatch(/Write a comment/);
  });

  it('is off with class_qa (teacher and student side) and the student portal; other workspaces get NOT_FOUND', async () => {
    const { cls, teacher, aarav, line } = await world();
    await shareClass(cls);
    const stranger = await makeTeacher({ features: FEATURES });
    actAs(stranger.user, { workspace: stranger.orgId });
    const foreign = await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'x' });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.error.code).toBe('NOT_FOUND');

    await setTeacherFeatures(teacher.userId, FEATURES.filter((f) => f !== 'student_portal'));
    actAs(aarav.user);
    const noPortal = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'x' });
    expect(noPortal.ok).toBe(false);

    await setTeacherFeatures(teacher.userId, FEATURES.filter((f) => f !== 'class_qa'));
    const off = await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'x' });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.error.code).toBe('FEATURE_DISABLED');
    actAs(teacher.user, { workspace: teacher.orgId });
    await expect(threadsForTeacherClass(await getTeacherContext(), cls.id)).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });

    await platformOn(['class_qa'], 'off');
    await setTeacherFeatures(teacher.userId, FEATURES);
    const platformOff = await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'x' });
    expect(platformOff.ok).toBe(false);
    await platformOn(['class_qa'], 'on');
  });
});

describe('class chat cards (messaging + class_qa)', () => {
  it('shows questions and comment threads in the class chat by visibility, and nothing when class_qa is off', async () => {
    const { cls, teacher, aarav, sneha, line, batchId } = await world();
    await shareClass(cls, [batchId]);

    actAs(aarav.user);
    const asked = await askQuestionAction({ classId: cls.id, atSec: 30, text: 'Why a queue?' });
    expect(asked.ok).toBe(true);
    await addCommentAction({ as: 'student', classId: cls.id, segmentId: line.id, body: 'Nice example' });

    // Teacher: the private question and the thread, in the class chat.
    actAs(teacher.user, { workspace: teacher.orgId });
    const tctx = await getTeacherContext();
    const chat = await openClassChat(tctx, cls.id);
    const detail = await getConversation(tctx, chat.conversationId);
    expect(detail.cards.map((c) => c.kind).sort()).toEqual(['comments', 'question']);
    const q = detail.cards.find((c) => c.kind === 'question');
    expect(q).toMatchObject({ text: 'Why a queue?', status: 'open', isPublic: false });
    expect(q?.href).toContain(`/teach/classes/${cls.id}?tab=summary&t=30`);

    // Sneha doesn't see Aarav's private question, only the shared thread.
    actAs(sneha.user);
    const sctx = await getStudentContext();
    expect((await getConversation(sctx, chat.conversationId)).cards.map((c) => c.kind)).toEqual(['comments']);

    // Once answered publicly, classmates see it with the reply.
    actAs(teacher.user, { workspace: teacher.orgId });
    await answerQuestionAction({ questionId: asked.ok ? asked.data.id : '', body: 'FIFO order.', makePublic: true });
    actAs(sneha.user);
    const after = await classChatCards(await getStudentContext(), cls.id);
    const answered = after.find((c) => c.kind === 'question');
    expect(answered?.kind === 'question' && answered.replies[0]?.body).toBe('FIFO order.');

    // class_qa off → plain class chat.
    await setTeacherFeatures(teacher.userId, FEATURES.filter((f) => f !== 'class_qa'));
    expect((await getConversation(await getStudentContext(), chat.conversationId)).cards).toEqual([]);
    actAs(teacher.user, { workspace: teacher.orgId });
    expect((await getConversation(await getTeacherContext(), chat.conversationId)).cards).toEqual([]);
  });

  it('does not show comment threads to students before the summary is shared with them', async () => {
    const { cls, teacher, aarav, line } = await world();
    actAs(teacher.user, { workspace: teacher.orgId });
    await addCommentAction({ as: 'teacher', classId: cls.id, segmentId: line.id, body: 'Draft note' });
    await shareClass(cls);
    await getDb().update(classSummaries).set({ publishedAt: null }).where(eq(classSummaries.classId, cls.id));
    actAs(aarav.user);
    expect(await classChatCards(await getStudentContext(), cls.id)).toEqual([]);
  });
});
