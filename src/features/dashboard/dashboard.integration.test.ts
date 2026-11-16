import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assignmentAudiences,
  assignments,
  batchTeachers,
  classes,
  contentItems,
  conversationMembers,
  conversations,
  messages,
  quizAttempts,
  quizQuestions,
  quizzes,
  submissions,
} from '@/db/schema';
import { gradingQueue, workToGradeSummary } from '@/features/assignments';
import { getContributions } from '@/features/registry';
import { getTeacherContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { createTestDb, type TestDb } from '@/lib/db/test-db';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { actAs, makeStudent, makeTeacher, platformOn } from '@/lib/testing';
import { setTeacherFeatures } from '@/lib/tenancy';
import { renderWidget } from './components/widget-slot';
import { classesToReview, upcomingClasses, waitingForReply } from './server/dashboard';
import { greeting, homeStatus } from './server/home';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await platformOn(FEATURE_KEYS);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => actAs(null));

const counterIds = (features: FeatureKey[]) =>
  getContributions(new Set(features), 'dashboardWidgets')
    .filter((w) => w.kind === 'counter')
    .map((w) => w.id);

describe('dashboard counters: registry gating', () => {
  it('shows the four counters in order when their features are on', () => {
    expect(counterIds([...FEATURE_KEYS])).toEqual([
      'assignments.work-to-grade',
      'summaries.classes-to-review',
      'messaging.waiting-for-reply',
      'student_insights.falling-behind',
    ]);
  });

  it('hides each counter when its feature is off', () => {
    const without = (k: FeatureKey) => FEATURE_KEYS.filter((x) => x !== k);
    expect(counterIds(without('assignments'))).not.toContain('assignments.work-to-grade');
    expect(counterIds(without('student_insights'))).not.toContain('student_insights.falling-behind');
    expect(counterIds(without('messaging'))).not.toContain('messaging.waiting-for-reply');
    expect(counterIds(without('summaries'))).not.toContain('summaries.classes-to-review');
    expect(counterIds(['dashboard'])).toEqual([]);
  });

  it('dashboard panels disappear when the dashboard is off', () => {
    const ids = getContributions(new Set(FEATURE_KEYS.filter((k) => k !== 'dashboard')), 'dashboardWidgets').map(
      (w) => w.id,
    );
    expect(ids.filter((id) => id.startsWith('dashboard.'))).toEqual([]);
  });
});

async function setup(features: FeatureKey[]) {
  const teacher = await makeTeacher({ features, name: 'Priya Sharma' });
  const s = await makeStudent({ orgId: teacher.orgId, teacherId: teacher.userId, name: 'Sneha Iyer' });
  actAs(teacher.user, { workspace: teacher.orgId });
  return { teacher, s };
}

describe('built-in counters for shared tables', () => {
  it('classes to review counts processed classes, only when summaries is on', async () => {
    const { teacher } = await setup(['dashboard', 'scheduling', 'recording', 'summaries']);
    await getDb().insert(classes).values([
      { orgId: teacher.orgId, teacherId: teacher.userId, title: 'Graphs', startsAt: new Date(Date.now() - 86_400_000), status: 'needs_review' },
      { orgId: teacher.orgId, teacherId: teacher.userId, title: 'Trees', startsAt: new Date(Date.now() - 2 * 86_400_000), status: 'ready' },
      { orgId: teacher.orgId, teacherId: teacher.userId, title: 'Later', startsAt: new Date(Date.now() + 3_600_000), status: 'scheduled' },
    ]);
    const ctx = await getTeacherContext();
    expect((await classesToReview(ctx))?.map((c) => c.title)).toEqual(['Graphs']);
    expect((await upcomingClasses(ctx))?.map((c) => c.title)).toContain('Later');

    // The fallback renders when the owning contribution renders nothing (phase-1 placeholder).
    const widget = getContributions(ctx.features, 'dashboardWidgets').find((w) => w.id === 'summaries.classes-to-review');
    expect(widget).toBeDefined();
    expect(await renderWidget(widget!, ctx)).not.toBeNull();

    await setTeacherFeatures(teacher.userId, ['dashboard', 'scheduling']);
    const off = await getTeacherContext();
    expect(await classesToReview(off)).toBeNull();
    expect(await renderWidget(widget!, off)).toBeNull();
  });

  it('waiting for your reply counts unread student messages, only when messaging is on', async () => {
    const { teacher, s } = await setup(['dashboard', 'messaging']);
    const db = getDb();
    const [c] = await db
      .insert(conversations)
      .values({ orgId: teacher.orgId, kind: 'direct', directKey: `${teacher.userId}:${s.userId}` })
      .returning({ id: conversations.id });
    await db.insert(conversationMembers).values([
      { conversationId: c!.id, userId: teacher.userId, orgId: teacher.orgId, role: 'teacher', lastReadAt: new Date(Date.now() - 60_000) },
      { conversationId: c!.id, userId: s.userId, orgId: teacher.orgId, role: 'student' },
    ]);
    await db.insert(messages).values([
      { orgId: teacher.orgId, conversationId: c!.id, authorId: s.userId, body: 'old', createdAt: new Date(Date.now() - 120_000) },
      { orgId: teacher.orgId, conversationId: c!.id, authorId: teacher.userId, body: 'my own message', createdAt: new Date(Date.now() - 90_000) },
      { orgId: teacher.orgId, conversationId: c!.id, authorId: s.userId, body: 'Is BFS on the test?' },
    ]);
    const data = await waitingForReply(await getTeacherContext());
    expect(data?.chats).toMatchObject([{ unread: 1, text: 'Is BFS on the test?', name: 'Sneha Iyer' }]);

    // Review #14: a batch chat of a batch this teacher no longer teaches doesn't count, even with a stale member row.
    const [batchChat] = await db
      .insert(conversations)
      .values({ orgId: teacher.orgId, kind: 'batch', batchId: s.batchId, name: 'Old batch' })
      .returning({ id: conversations.id });
    await db.insert(conversationMembers).values([
      { conversationId: batchChat!.id, userId: teacher.userId, orgId: teacher.orgId, role: 'teacher' },
      { conversationId: batchChat!.id, userId: s.userId, orgId: teacher.orgId, role: 'student' },
    ]);
    await db.insert(messages).values({ orgId: teacher.orgId, conversationId: batchChat!.id, authorId: s.userId, body: 'Anyone?' });
    expect((await waitingForReply(await getTeacherContext()))?.chats).toHaveLength(2);
    await db.delete(batchTeachers).where(eq(batchTeachers.batchId, s.batchId));
    expect((await waitingForReply(await getTeacherContext()))?.chats.map((x) => x.text)).toEqual(['Is BFS on the test?']);
    expect(await homeStatus(await getTeacherContext())).toBe('1 thing needs you');

    await setTeacherFeatures(teacher.userId, ['dashboard']);
    expect(await waitingForReply(await getTeacherContext())).toBeNull();
  });

  it('work to grade counts submissions and, when quizzes is on, quiz answers needing marks', async () => {
    const { teacher, s } = await setup(['dashboard', 'assignments', 'content_library', 'quizzes']);
    const db = getDb();
    const [a] = await db
      .insert(assignments)
      .values({ orgId: teacher.orgId, teacherId: teacher.userId, title: 'Dijkstra', status: 'published' })
      .returning({ id: assignments.id });
    await db.insert(assignmentAudiences).values({ orgId: teacher.orgId, assignmentId: a!.id, audienceKind: 'batch', batchId: s.batchId });
    await db.insert(submissions).values({ orgId: teacher.orgId, assignmentId: a!.id, studentId: s.studentId, status: 'submitted', submittedAt: new Date() });
    const [item] = await db
      .insert(contentItems)
      .values({ orgId: teacher.orgId, ownerId: teacher.userId, type: 'quiz', title: 'Graphs quiz' })
      .returning({ id: contentItems.id });
    const [quiz] = await db.insert(quizzes).values({ orgId: teacher.orgId, contentItemId: item!.id }).returning({ id: quizzes.id });
    const longQs = await db
      .insert(quizQuestions)
      .values([
        { orgId: teacher.orgId, quizId: quiz!.id, position: 0, kind: 'long', prompt: 'Explain Dijkstra', marks: 5 },
        { orgId: teacher.orgId, quizId: quiz!.id, position: 1, kind: 'long', prompt: 'Explain BFS', marks: 3 },
      ])
      .returning({ id: quizQuestions.id });
    // One attempt with two written answers waiting: one piece of work (read via quizzes' listUngradedQuizAnswers).
    await db.insert(quizAttempts).values({
      orgId: teacher.orgId,
      quizId: quiz!.id,
      contentItemId: item!.id,
      studentId: s.studentId,
      status: 'submitted',
      submittedAt: new Date(),
      score: null,
      needsGrading: true,
      questionOrder: longQs.map((q) => q.id),
      answers: longQs.map((q) => ({ questionId: q.id, text: 'Because…', pending: true })),
    });
    // A submitted attempt with nothing left to mark is not counted.
    await db.insert(quizAttempts).values({
      orgId: teacher.orgId,
      quizId: quiz!.id,
      contentItemId: item!.id,
      studentId: s.studentId,
      attemptNo: 2,
      status: 'submitted',
      submittedAt: new Date(),
      score: 8,
      needsGrading: false,
    });
    expect(await workToGradeSummary(await getTeacherContext())).toMatchObject({ count: 2, items: 2 });
    const queue = await gradingQueue(await getTeacherContext());
    expect(queue.find((q) => q.kind === 'quiz')).toMatchObject({
      title: 'Graphs quiz',
      marks: 8,
      quizItemId: item!.id,
      href: expect.stringContaining('/teach/quizzes/grading?attempt='),
    });
    await setTeacherFeatures(teacher.userId, ['dashboard', 'assignments']);
    expect(await workToGradeSummary(await getTeacherContext())).toMatchObject({ count: 1 });
  });

  it('another workspace’s data never shows up', async () => {
    const a = await setup(['dashboard', 'scheduling', 'recording', 'summaries']);
    await getDb()
      .insert(classes)
      .values({ orgId: a.teacher.orgId, teacherId: a.teacher.userId, title: 'Mine', startsAt: new Date(), status: 'needs_review' });
    await setup(['dashboard', 'scheduling', 'recording', 'summaries']);
    expect(await classesToReview(await getTeacherContext())).toEqual([]);
  });
});

describe('greeting', () => {
  it('follows the viewer’s time zone', () => {
    expect(greeting(new Date('2026-11-14T03:00:00Z'), 'Asia/Kolkata')).toBe('Good morning');
    expect(greeting(new Date('2026-11-14T08:00:00Z'), 'Asia/Kolkata')).toBe('Good afternoon');
    expect(greeting(new Date('2026-11-14T13:00:00Z'), 'Asia/Kolkata')).toBe('Good evening');
  });
});
