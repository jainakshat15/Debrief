import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { assignmentAudiences, assignments, classes, files, grades, submissions, topics, users } from '@/db/schema';
import { requireStudentFeature, type StudentContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { conflict, notFound, validation } from '@/lib/errors';
import { studentFeaturesFor, type FeatureKey } from '@/lib/features';
import { notify } from '@/lib/notifications';
import { createFileRecord } from '@/lib/storage';
import { track } from '@/lib/usage';
import {
  canTransition,
  fileLimitErrors,
  submissionWindow,
  TRANSITION_MESSAGES,
  WINDOW_MESSAGES,
  workState,
} from '../policy';
import { audienceMatches } from './roster';
import { withVisibleIntegrations } from './visible';
import { quizItemsWithVisibleResults } from '@/features/quizzes';

/**
 * Student-side assignment services. A student sees an assignment when it is shared (or closed) in a workspace where
 * they are on the roster, its audience includes one of their batches or them, and `assignments` is on (student side)
 * for the teacher who set it.
 */

type AssignmentRow = typeof assignments.$inferSelect;

async function visibleAssignmentIds(ctx: StudentContext): Promise<{ id: string; studentId: string }[]> {
  const db = getDb();
  const out: { id: string; studentId: string }[] = [];
  for (const roster of ctx.rosters) {
    const rows = await db
      .selectDistinct({ id: assignments.id })
      .from(assignments)
      .innerJoin(assignmentAudiences, eq(assignmentAudiences.assignmentId, assignments.id))
      .where(
        and(
          eq(assignments.orgId, roster.orgId),
          inArray(assignments.status, ['published', 'closed']),
          audienceMatches(roster.studentId, roster.batchIds),
        ),
      );
    for (const r of rows) out.push({ id: r.id, studentId: roster.studentId });
  }
  return out;
}

async function ownerFeatures(cache: Map<string, ReadonlySet<FeatureKey>>, teacherId: string, orgId: string) {
  const key = `${teacherId}:${orgId}`;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const { features } = await studentFeaturesFor({ teacherId, orgId });
  cache.set(key, features);
  return features;
}

export interface StudentWorkItem {
  assignment: AssignmentRow;
  teacherName: string;
  classTitle: string | null;
  submission: typeof submissions.$inferSelect | null;
  state: ReturnType<typeof workState>;
}

export async function listStudentWork(ctx: StudentContext, now = new Date()): Promise<StudentWorkItem[]> {
  const visible = await visibleAssignmentIds(ctx);
  if (!visible.length) return [];
  const db = getDb();
  const rows = await db
    .select({ assignment: assignments, teacherName: users.name, classTitle: classes.title })
    .from(assignments)
    .innerJoin(users, eq(users.id, assignments.teacherId))
    .leftJoin(classes, eq(classes.id, assignments.classId))
    .where(
      inArray(
        assignments.id,
        visible.map((v) => v.id),
      ),
    );
  const studentIds = [...new Set(visible.map((v) => v.studentId))];
  const subs = await db
    .select()
    .from(submissions)
    .where(
      and(
        inArray(
          submissions.assignmentId,
          visible.map((v) => v.id),
        ),
        inArray(submissions.studentId, studentIds),
      ),
    );
  const cache = new Map<string, ReadonlySet<FeatureKey>>();
  const out: StudentWorkItem[] = [];
  for (const r of rows) {
    if (!ctx.teachers.some((t) => t.teacherId === r.assignment.teacherId && t.orgId === r.assignment.orgId)) continue;
    const features = await ownerFeatures(cache, r.assignment.teacherId, r.assignment.orgId);
    if (!features.has('assignments')) continue;
    const studentId = visible.find((v) => v.id === r.assignment.id)?.studentId;
    const submission = subs.find((s) => s.assignmentId === r.assignment.id && s.studentId === studentId) ?? null;
    const assignment = withVisibleIntegrations(r.assignment, features);
    out.push({ ...r, assignment, submission, state: workState(assignment, submission, now) });
  }
  return out.sort(
    (a, b) =>
      (a.assignment.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
      (b.assignment.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
  );
}

/** One assignment for the signed-in student (NOT_FOUND when they can't see it). */
export async function studentAssignment(ctx: StudentContext, assignmentId: string, now = new Date()) {
  const visible = (await visibleAssignmentIds(ctx)).find((v) => v.id === assignmentId);
  if (!visible) throw notFound('Assignment');
  const db = getDb();
  const [row] = await db
    .select({ assignment: assignments, teacherName: users.name, classTitle: classes.title })
    .from(assignments)
    .innerJoin(users, eq(users.id, assignments.teacherId))
    .leftJoin(classes, eq(classes.id, assignments.classId))
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  if (!row) throw notFound('Assignment');
  await requireStudentFeature(ctx, 'assignments', { teacherId: row.assignment.teacherId, orgId: row.assignment.orgId });
  const { features } = await studentFeaturesFor({ teacherId: row.assignment.teacherId, orgId: row.assignment.orgId });
  row.assignment = withVisibleIntegrations(row.assignment, features);
  const [submission] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.assignmentId, assignmentId), eq(submissions.studentId, visible.studentId)))
    .limit(1);
  const fileIds = [...row.assignment.attachmentFileIds, ...(submission?.fileIds ?? [])];
  const fileRows = fileIds.length
    ? await db
        .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, sizeBytes: files.sizeBytes })
        .from(files)
        .where(and(eq(files.orgId, row.assignment.orgId), inArray(files.id, fileIds), eq(files.status, 'ready')))
    : [];
  const sub = submission ?? null;
  return {
    ...row,
    studentId: visible.studentId,
    submission: sub,
    state: workState(row.assignment, sub, now),
    window: submissionWindow(row.assignment, sub, now),
    attachments: fileRows.filter((f) => row.assignment.attachmentFileIds.includes(f.id)),
    submittedFiles: fileRows.filter((f) => sub?.fileIds.includes(f.id)),
  };
}

/** Step 1 of a file upload for a submission: checks the assignment's limits before handing out an upload URL. */
export async function requestSubmissionUpload(
  ctx: StudentContext,
  input: { assignmentId: string; filename: string; mimeType: string; sizeBytes: number },
) {
  const view = await studentAssignment(ctx, input.assignmentId);
  if (!view.window.open) throw conflict(WINDOW_MESSAGES[view.window.reason]);
  const errors = fileLimitErrors([input], view.assignment);
  if (errors.length) throw validation({ file: errors });
  const created = await createFileRecord({
    orgId: view.assignment.orgId,
    ownerId: ctx.userId,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    purpose: 'submission',
    feature: 'assignments',
  });
  return {
    fileId: created.file.id,
    uploadUrl: created.uploadUrl,
    method: created.uploadMethod,
    headers: created.uploadHeaders,
  };
}

/** Hands in (or re-hands in) work. Late work is marked late and carries the penalty in force now. */
export async function submitWork(
  ctx: StudentContext,
  input: { assignmentId: string; text: string; fileIds: string[] },
  now = new Date(),
) {
  const view = await studentAssignment(ctx, input.assignmentId, now);
  const a = view.assignment;
  const s = view.submission;
  if (!canTransition(s?.status === 'opened' ? 'opened' : (s?.status ?? null), 'submit')) {
    throw conflict(TRANSITION_MESSAGES.submit);
  }
  if (!view.window.open) throw conflict(WINDOW_MESSAGES[view.window.reason]);
  const text = a.allowText ? input.text : '';
  if (!a.allowText && input.text) throw validation({ text: ['This assignment only takes files.'] });
  const fileIds = [...new Set(input.fileIds)];
  if (!text && fileIds.length === 0) throw validation({ text: ['Type an answer or upload a file first'] });
  if (fileIds.length) {
    const rows = await getDb()
      .select()
      .from(files)
      .where(and(inArray(files.id, fileIds), eq(files.ownerId, ctx.userId), eq(files.orgId, a.orgId)));
    if (rows.length !== fileIds.length || rows.some((r) => r.status !== 'ready' || r.purpose !== 'submission')) {
      throw validation({ file: ['One of your files didn’t finish uploading. Upload it again.'] });
    }
    const errors = fileLimitErrors(rows, a);
    if (errors.length) throw validation({ file: errors });
  }
  const late = view.window.late;
  const penaltyPct = view.window.penaltyPct;
  await withTransaction(async (tx) => {
    const saved = await tx
      .insert(submissions)
      .values({
        orgId: a.orgId,
        assignmentId: a.id,
        studentId: view.studentId,
        status: 'submitted',
        text: text || null,
        fileIds,
        openedAt: now,
        submittedAt: now,
        late,
        penaltyPct,
        attempts: 1,
      })
      .onConflictDoUpdate({
        target: [submissions.assignmentId, submissions.studentId],
        set: {
          status: 'submitted',
          text: text || null,
          fileIds,
          submittedAt: now,
          late,
          penaltyPct,
          attempts: (s?.attempts ?? 0) + 1,
        },
        // Compare-and-set: if the teacher graded (or returned) it meanwhile, don't silently replace that.
        setWhere: s ? eq(submissions.status, s.status) : undefined,
      })
      .returning({ id: submissions.id });
    if (!saved.length) throw conflict('Your teacher just updated this work. Reload to see it, then hand in again.');
  });
  await notify({
    feature: 'assignments',
    type: 'assignments.submitted',
    orgId: a.orgId,
    teacherId: a.teacherId,
    audience: 'teacher',
    userIds: [a.teacherId],
    title: `${ctx.viewer.name} ${s?.status === 'submitted' || s?.status === 'returned' ? 'resubmitted' : 'handed in'} “${a.title}”`,
    body: late ? 'Handed in late.' : undefined,
    href: `/teach/assignments/${a.id}`,
  });
  await track(ctx, 'assignments.submitted', { late }, { orgId: a.orgId, teacherId: a.teacherId });
  return { late, teacherName: view.teacherName };
}

/** Student marks the assignment as opened (first view), so the teacher sees "Opened". Idempotent. */
export async function markOpened(ctx: StudentContext, assignmentId: string) {
  const view = await studentAssignment(ctx, assignmentId);
  if (view.submission?.openedAt) return;
  await getDb()
    .insert(submissions)
    .values({
      orgId: view.assignment.orgId,
      assignmentId,
      studentId: view.studentId,
      status: 'opened',
      openedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [submissions.assignmentId, submissions.studentId],
      set: { openedAt: new Date() },
    });
}

export async function requestRegrade(ctx: StudentContext, input: { assignmentId: string; reason: string }) {
  const view = await studentAssignment(ctx, input.assignmentId);
  const s = view.submission;
  if (!s || !canTransition(s.status, 'request_regrade')) throw conflict(TRANSITION_MESSAGES.request_regrade);
  if (s.regradeRequestedAt && !s.regradeResolvedAt) throw conflict('You already asked for a regrade.');
  await getDb()
    .update(submissions)
    .set({ regradeRequestedAt: new Date(), regradeReason: input.reason, regradeResolvedAt: null })
    .where(eq(submissions.id, s.id));
  await notify({
    feature: 'assignments',
    type: 'assignments.regrade_requested',
    orgId: view.assignment.orgId,
    teacherId: view.assignment.teacherId,
    audience: 'teacher',
    userIds: [view.assignment.teacherId],
    title: `${ctx.viewer.name} asked for a regrade of “${view.assignment.title}”`,
    body: input.reason,
    href: `/teach/grading/${s.id}`,
  });
}

/** "My marks": every graded thing for the student, from teachers whose feature for that source is on. */
export async function studentMarks(ctx: StudentContext) {
  if (!ctx.studentIds.length) return [];
  const rows = await getDb()
    .select()
    .from(grades)
    .where(inArray(grades.studentId, ctx.studentIds))
    .orderBy(desc(grades.gradedAt));
  const cache = new Map<string, ReadonlySet<FeatureKey>>();
  const out: (typeof rows)[number][] = [];
  for (const r of rows) {
    if (!r.teacherId) continue;
    const key = `${r.teacherId}:${r.orgId}`;
    let features = cache.get(key);
    if (!features) {
      features = (await studentFeaturesFor({ teacherId: r.teacherId, orgId: r.orgId })).features;
      cache.set(key, features);
    }
    const feature: FeatureKey = r.source === 'quiz' ? 'quizzes' : r.source === 'assignment' ? 'assignments' : 'content_library';
    if (features.has(feature)) out.push(r);
  }
  // A quiz that hides results (never / until everyone's close date) hides its grade too.
  const quizIds = out.filter((r) => r.source === 'quiz').map((r) => r.sourceId);
  if (!quizIds.length) return out;
  const visible = await quizItemsWithVisibleResults(quizIds);
  return out.filter((r) => r.source !== 'quiz' || visible.has(r.sourceId));
}

/** Names of the syllabus topics an assignment is linked to (same workspace). */
export async function topicNamesFor(orgId: string, topicIds: readonly string[]): Promise<string[]> {
  if (!topicIds.length) return [];
  const rows = await getDb()
    .select({ name: topics.name })
    .from(topics)
    .where(and(eq(topics.orgId, orgId), inArray(topics.id, [...topicIds])));
  return rows.map((r) => r.name);
}
