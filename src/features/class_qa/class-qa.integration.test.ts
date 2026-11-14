import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classes, notifications } from '@/db/schema';
import { clearAiFixtures, registerAiFixture } from '@/lib/ai';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
// eslint-disable-next-line no-restricted-imports -- test helpers of the recording family
import { ALL_RECORDING_FEATURES, makeClassWorld } from '@/features/recording/testing';
import { answerQuestionAction, askQuestionAction, setVisibilityAction, suggestAnswerAction } from './actions';
import { myQuestions, questionInbox, questionsForStudentClass } from './server/service';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  clearAiFixtures();
  await platformOn();
  actAs(null);
});

/** A reviewed (ready) class with Q&A on. */
async function readyClass(features = ALL_RECORDING_FEATURES) {
  const world = await makeClassWorld({ features, startsInMin: -120 });
  await getDb().update(classes).set({ status: 'ready', sections: { summary: true, recording: true, todos: true, content: true, qa: true } }).where(eq(classes.id, world.cls.id));
  return world;
}

describe('questions on the recording', () => {
  it('student asks about a moment → teacher inbox → AI suggestion → answer → student notified; public answers reach classmates', async () => {
    const { cls, teacher, aarav, sneha } = await readyClass();
    actAs(aarav.user);
    const asked = await askQuestionAction({ classId: cls.id, atSec: 754, text: 'Why mark visited on enqueue?' });
    expect(asked.ok).toBe(true);
    if (!asked.ok) return;

    // Teacher is notified and sees it waiting.
    const tn = await getDb().select().from(notifications).where(and(eq(notifications.userId, teacher.userId), eq(notifications.type, 'class_qa.asked')));
    expect(tn).toHaveLength(1);
    actAs(teacher.user, { workspace: teacher.orgId });
    const inbox = await questionInbox(await getTeacherContext(), 'open');
    expect(inbox.map((q) => q.text)).toEqual(['Why mark visited on enqueue?']);
    expect(inbox[0]).toMatchObject({ atSec: 754, author: 'Aarav Patel', status: 'open', isPublic: false });

    // Before it is answered and made public, Sneha can't see it.
    actAs(sneha.user);
    expect((await questionsForStudentClass(await getStudentContext(), cls.id)).questions).toHaveLength(0);

    actAs(teacher.user, { workspace: teacher.orgId });
    registerAiFixture('class_qa.suggest_answer', { text: 'Marking on enqueue keeps each node in the queue once.' });
    const suggestion = await suggestAnswerAction({ questionId: asked.data.id });
    expect(suggestion.ok && suggestion.data.suggestion).toBe('Marking on enqueue keeps each node in the queue once.');
    const answered = await answerQuestionAction({ questionId: asked.data.id, body: 'Each node enters the queue once.', makePublic: true });
    expect(answered.ok).toBe(true);
    expect(await questionInbox(await getTeacherContext(), 'open')).toHaveLength(0);

    const sn = await getDb().select().from(notifications).where(and(eq(notifications.userId, aarav.userId), eq(notifications.type, 'class_qa.answered')));
    expect(sn).toHaveLength(1);

    actAs(sneha.user);
    const seen = (await questionsForStudentClass(await getStudentContext(), cls.id)).questions;
    expect(seen).toHaveLength(1);
    expect(seen[0]?.replies[0]?.body).toBe('Each node enters the queue once.');
    expect(seen[0]?.aiSuggestion).toBeNull(); // students never see the AI draft

    actAs(teacher.user, { workspace: teacher.orgId });
    await setVisibilityAction({ questionId: asked.data.id, isPublic: false });
    actAs(sneha.user);
    expect((await questionsForStudentClass(await getStudentContext(), cls.id)).questions).toHaveLength(0);
    actAs(aarav.user);
    expect(await myQuestions(await getStudentContext())).toHaveLength(1);
  });

  it('validates the question', async () => {
    const { cls, aarav } = await readyClass();
    actAs(aarav.user);
    const res = await askQuestionAction({ classId: cls.id, atSec: 10, text: '   ' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.fieldErrors?.text?.[0]).toMatch(/Write your question/);
  });

  it('students cannot ask before the class is shared', async () => {
    const { cls, aarav } = await readyClass();
    await getDb().update(classes).set({ status: 'needs_review' }).where(eq(classes.id, cls.id));
    actAs(aarav.user);
    const res = await askQuestionAction({ classId: cls.id, atSec: 10, text: 'Hello?' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('CONFLICT');
  });
});

describe('gating and tenancy', () => {
  it('blocks asking and answering when class_qa is off for the teacher', async () => {
    const { cls, teacher, aarav } = await readyClass();
    await setTeacherFeatures(teacher.userId, ['scheduling', 'recording', 'summaries', 'student_portal']);
    actAs(aarav.user);
    const res = await askQuestionAction({ classId: cls.id, atSec: 10, text: 'Hi' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    actAs(teacher.user, { workspace: teacher.orgId });
    await expect(questionInbox(await getTeacherContext(), 'open')).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
  });

  it('is blocked at the platform switch', async () => {
    const { cls, aarav } = await readyClass();
    await platformOn(['class_qa'], 'off');
    actAs(aarav.user);
    const res = await askQuestionAction({ classId: cls.id, atSec: 10, text: 'Hi' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FEATURE_DISABLED');
    await platformOn(['class_qa'], 'on');
  });

  it('students of other workspaces and other teachers cannot reach the class', async () => {
    const { cls, aarav } = await readyClass();
    const other = await makeTeacher({ features: ALL_RECORDING_FEATURES });
    const stranger = await makeStudent({ orgId: other.orgId, teacherId: other.userId });
    actAs(stranger.user);
    const res = await askQuestionAction({ classId: cls.id, atSec: 10, text: 'Hi' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NOT_FOUND');

    actAs(aarav.user);
    const asked = await askQuestionAction({ classId: cls.id, atSec: 10, text: 'Mine' });
    actAs(other.user, { workspace: other.orgId });
    const answer = await answerQuestionAction({ questionId: asked.ok ? asked.data.id : 'cq_x', body: 'Not yours', makePublic: false });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.error.code).toBe('NOT_FOUND');
  });
});
