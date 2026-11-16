import 'server-only';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  assignmentAudiences,
  assignments,
  chapters,
  classes,
  files,
  subjects,
  submissions,
  topics,
  type SubmissionFileKind,
} from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction, type Db, type Tx } from '@/lib/db';
import { formatDateTime } from '@/lib/dates';
import { conflict, notFound, validation } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { notify } from '@/lib/notifications';
import { createFileRecord } from '@/lib/storage';
import { track } from '@/lib/usage';
import { workState, type WorkState } from '../policy';
import type { AssignmentFields } from '../schemas';
import { assertMaterialOwned, shareMaterial } from './material';
import { scheduleReminder, sendReminders } from './reminders';
import { withVisibleIntegrations } from './visible';
import {
  assertBatchesTaught,
  assertStudentsTaught,
  assignedStudents,
  studentsOfBatches,
  taughtBatches,
} from './roster';

/** Teacher-side assignment services. Every function checks the feature and scopes by workspace and owner. */

export type AssignmentRow = typeof assignments.$inferSelect;
export type SubmissionRow = typeof submissions.$inferSelect;

export async function loadOwnAssignment(ctx: TeacherContext, id: string, db: Db | Tx = getDb()) {
  const [a] = await db
    .select()
    .from(assignments)
    .where(and(eq(assignments.orgId, ctx.orgId), eq(assignments.id, id), eq(assignments.teacherId, ctx.userId)))
    .limit(1);
  if (!a) throw notFound('Assignment');
  return a;
}

function remindAtFor(dueAt: Date | null, hours: number): Date | null {
  if (!dueAt || hours <= 0) return null;
  return new Date(dueAt.getTime() - hours * 3_600_000);
}

async function validateRefs(ctx: TeacherContext, f: AssignmentFields, db: Db | Tx) {
  await assertBatchesTaught(ctx, f.batchIds, db);
  await assertStudentsTaught(ctx, f.studentIds, db);
  if (f.classId) {
    const [c] = await db
      .select({ id: classes.id })
      .from(classes)
      .where(and(eq(classes.orgId, ctx.orgId), eq(classes.id, f.classId)))
      .limit(1);
    if (!c) throw validation({ classId: ['Pick one of your classes'] });
  }
  if (isEnabled(ctx, 'syllabus')) await assertSyllabusRefs(ctx, f, db);
  if (isEnabled(ctx, 'content_library') && f.contentItemIds.length) {
    await assertMaterialOwned(ctx, f.contentItemIds, db);
  }
  if (f.attachmentFileIds.length) {
    const rows = await db
      .select({ id: files.id, ownerId: files.ownerId, orgId: files.orgId, status: files.status })
      .from(files)
      .where(inArray(files.id, f.attachmentFileIds));
    const ok = rows.filter((r) => r.ownerId === ctx.userId && r.orgId === ctx.orgId && r.status === 'ready');
    if (ok.length !== f.attachmentFileIds.length) {
      throw validation({ attachmentFileIds: ['One of the attachments didn’t finish uploading. Upload it again.'] });
    }
  }
}

/** Subject, chapter and topics must come from this workspace's syllabus and fit together. */
async function assertSyllabusRefs(ctx: TeacherContext, f: AssignmentFields, db: Db | Tx) {
  const errors: Record<string, string[]> = {};
  if (f.chapterId && !f.subjectId) errors.chapterId = ['Pick the subject first'];
  if (f.subjectId) {
    const [s] = await db
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.orgId, ctx.orgId), eq(subjects.id, f.subjectId)))
      .limit(1);
    if (!s) errors.subjectId = ['Pick a subject from your syllabus'];
  }
  if (f.chapterId && f.subjectId) {
    const [c] = await db
      .select({ id: chapters.id })
      .from(chapters)
      .where(
        and(eq(chapters.orgId, ctx.orgId), eq(chapters.id, f.chapterId), eq(chapters.subjectId, f.subjectId)),
      )
      .limit(1);
    if (!c) errors.chapterId = ['Pick a chapter of this subject'];
  }
  if (f.topicIds.length) {
    const ids = [...new Set(f.topicIds)];
    const conds = [eq(topics.orgId, ctx.orgId), inArray(topics.id, ids)];
    if (f.chapterId) conds.push(eq(topics.chapterId, f.chapterId));
    else if (f.subjectId) conds.push(eq(topics.subjectId, f.subjectId));
    const found = await db.select({ id: topics.id }).from(topics).where(and(...conds));
    if (found.length !== ids.length) errors.topicIds = ['Pick topics from the chosen chapter'];
  }
  if (Object.keys(errors).length) throw validation(errors);
}

/**
 * Column values from the form. Values owned by a switched-off feature are left out, so what is stored is kept and
 * comes back when the feature is turned on again.
 */
function valuesFrom(ctx: TeacherContext, f: AssignmentFields, creating: boolean) {
  const syllabusOn = isEnabled(ctx, 'syllabus');
  const contentOn = isEnabled(ctx, 'content_library');
  const difficultyOn = isEnabled(ctx, 'difficulty');
  return {
    title: f.title,
    instructions: f.instructions || null,
    dueAt: f.dueAt,
    marks: f.marks,
    allowText: f.allowText,
    allowFiles: f.allowFiles,
    maxFiles: f.maxFiles,
    maxFileMb: f.maxFileMb,
    fileKinds: f.fileKinds as SubmissionFileKind[],
    allowLate: f.allowLate,
    lateUntil: f.allowLate ? f.lateUntil : null,
    latePenaltyPct: f.allowLate ? f.latePenaltyPct : 0,
    ...(difficultyOn ? { difficulty: f.difficulty } : creating ? { difficulty: null } : {}),
    classId: f.classId,
    ...(syllabusOn
      ? { subjectId: f.subjectId, chapterId: f.subjectId ? f.chapterId : null, topicIds: [...new Set(f.topicIds)] }
      : {}),
    ...(contentOn ? { contentItemIds: [...new Set(f.contentItemIds)] } : {}),
    attachmentFileIds: f.attachmentFileIds,
    rubric: f.rubric?.length ? f.rubric : null,
    remindAt: remindAtFor(f.dueAt, f.remindBeforeHours),
  };
}

async function writeAudience(tx: Tx, orgId: string, assignmentId: string, f: AssignmentFields) {
  await tx.delete(assignmentAudiences).where(eq(assignmentAudiences.assignmentId, assignmentId));
  const rows = [
    ...f.batchIds.map((batchId) => ({ orgId, assignmentId, audienceKind: 'batch' as const, batchId })),
    ...f.studentIds.map((studentId) => ({ orgId, assignmentId, audienceKind: 'student' as const, studentId })),
  ];
  if (rows.length) await tx.insert(assignmentAudiences).values(rows);
}

/** Creates (or updates) an assignment; `share` publishes it in the same step. */
export async function saveAssignment(
  ctx: TeacherContext,
  input: { id?: string; share: boolean; fields: AssignmentFields },
): Promise<{ id: string; shared: boolean; notified: number }> {
  requireFeature(ctx, 'assignments');
  const f = input.fields;
  if (input.share && f.batchIds.length === 0 && f.studentIds.length === 0) {
    throw validation({ batchIds: ['Pick at least one batch or student to share with'] });
  }
  const saved = await withTransaction(async (tx) => {
    await validateRefs(ctx, f, tx);
    if (input.id) {
      const existing = await loadOwnAssignment(ctx, input.id, tx);
      if (existing.status !== 'draft' && f.batchIds.length === 0 && f.studentIds.length === 0) {
        throw validation({ batchIds: ['A shared assignment needs at least one batch or student'] });
      }
      const before = await tx
        .select({ batchId: assignmentAudiences.batchId, studentId: assignmentAudiences.studentId })
        .from(assignmentAudiences)
        .where(eq(assignmentAudiences.assignmentId, existing.id));
      await tx.update(assignments).set(valuesFrom(ctx, f, false)).where(eq(assignments.id, existing.id));
      await writeAudience(tx, ctx.orgId, existing.id, f);
      return {
        id: existing.id,
        before: {
          contentItemIds: existing.contentItemIds,
          batchIds: before.flatMap((r) => (r.batchId ? [r.batchId] : [])),
          studentIds: before.flatMap((r) => (r.studentId ? [r.studentId] : [])),
        },
      };
    }
    const [row] = await tx
      .insert(assignments)
      .values({ orgId: ctx.orgId, teacherId: ctx.userId, status: 'draft', ...valuesFrom(ctx, f, true) })
      .returning({ id: assignments.id });
    if (!row) throw new Error('saveAssignment: insert returned no row');
    await writeAudience(tx, ctx.orgId, row.id, f);
    return { id: row.id, before: null };
  });
  const id = saved.id;
  if (!input.id) await track(ctx, 'assignments.created', { marks: f.marks });
  const current = await loadOwnAssignment(ctx, id);
  if (input.share && current.status === 'draft') {
    const { notified } = await shareAssignment(ctx, id);
    return { id, shared: true, notified };
  }
  if (current.status === 'published') {
    await scheduleReminder(current);
    // Already shared: give newly added students the material, and everyone the newly added material.
    if (saved.before) {
      const audience = { batchIds: f.batchIds, studentIds: f.studentIds };
      const addedItems = current.contentItemIds.filter((x) => !saved.before?.contentItemIds.includes(x));
      const keptItems = current.contentItemIds.filter((x) => saved.before?.contentItemIds.includes(x));
      const newTargets = {
        batchIds: f.batchIds.filter((x) => !saved.before?.batchIds.includes(x)),
        studentIds: f.studentIds.filter((x) => !saved.before?.studentIds.includes(x)),
      };
      await shareMaterial(ctx, current, addedItems, audience);
      await shareMaterial(ctx, current, keptItems, newTargets);
    }
  }
  return { id, shared: current.status !== 'draft', notified: 0 };
}

/** Draft → shared: students see it, get notified, and the reminder is scheduled. */
export async function shareAssignment(ctx: TeacherContext, id: string): Promise<{ notified: number }> {
  requireFeature(ctx, 'assignments');
  const a = await loadOwnAssignment(ctx, id);
  if (a.status === 'published') return { notified: 0 };
  const roster = await assignedStudents(ctx.orgId, id);
  if (!roster.length) throw validation({ batchIds: ['Pick at least one batch or student to share with'] });
  const [updated] = await getDb()
    .update(assignments)
    .set({ status: 'published', publishedAt: a.publishedAt ?? new Date() })
    .where(eq(assignments.id, id))
    .returning();
  if (!updated) throw notFound('Assignment');
  let notified = 0;
  if (a.status === 'draft') {
    const result = await notify({
      feature: 'assignments',
      type: 'assignments.shared',
      orgId: ctx.orgId,
      teacherId: ctx.userId,
      audience: 'student',
      userIds: roster.flatMap((s) => (s.userId ? [s.userId] : [])),
      title: `New assignment: “${a.title}”`,
      body: a.dueAt ? `Due ${formatDateTime(a.dueAt, { timeZone: ctx.timeZone })}` : undefined,
      href: `/learn/assignments/${a.id}`,
      email: { actionLabel: 'Open assignment' },
    });
    notified = result.suppressed ? 0 : result.delivered;
    const audience = await getDb()
      .select({ batchId: assignmentAudiences.batchId, studentId: assignmentAudiences.studentId })
      .from(assignmentAudiences)
      .where(eq(assignmentAudiences.assignmentId, id));
    await shareMaterial(ctx, updated, updated.contentItemIds, {
      batchIds: audience.flatMap((r) => (r.batchId ? [r.batchId] : [])),
      studentIds: audience.flatMap((r) => (r.studentId ? [r.studentId] : [])),
    });
  }
  await scheduleReminder(updated);
  await track(ctx, 'assignments.shared', { students: roster.length });
  return { notified };
}

export async function setAssignmentOpen(ctx: TeacherContext, id: string, open: boolean) {
  requireFeature(ctx, 'assignments');
  const a = await loadOwnAssignment(ctx, id);
  if (a.status === 'draft') throw conflict('Share the assignment first.');
  await getDb()
    .update(assignments)
    .set({ status: open ? 'published' : 'closed' })
    .where(eq(assignments.id, id));
}

export async function deleteAssignment(ctx: TeacherContext, id: string) {
  requireFeature(ctx, 'assignments');
  const a = await loadOwnAssignment(ctx, id);
  await getDb().delete(assignments).where(eq(assignments.id, a.id));
  await track(ctx, 'assignments.deleted');
}

/**
 * Reminds students who still owe the work: everyone (`studentIds` omitted), or the given students (one row's
 * "Remind", or the class grid's "Remind N"). At most once per student per day.
 */
export async function remindStudents(ctx: TeacherContext, id: string, studentIds?: readonly string[]) {
  requireFeature(ctx, 'assignments');
  const a = await loadOwnAssignment(ctx, id);
  if (a.status !== 'published') throw conflict('Only shared, open assignments can send reminders.');
  if (studentIds) {
    const roster = new Set((await assignedStudents(ctx.orgId, a.id)).map((s) => s.id));
    if (studentIds.some((s) => !roster.has(s))) throw notFound('Student');
  }
  const result = await sendReminders(ctx.orgId, id, { timeZone: ctx.timeZone, studentIds });
  await track(ctx, 'assignments.reminded', { students: result.reminded, picked: studentIds?.length ?? null });
  return result;
}

/** Gives one student a later due date (null removes the extension). */
export async function extendDeadline(
  ctx: TeacherContext,
  input: { assignmentId: string; studentId: string; dueAt: Date | null },
) {
  requireFeature(ctx, 'assignments');
  const a = await loadOwnAssignment(ctx, input.assignmentId);
  const roster = await assignedStudents(ctx.orgId, a.id);
  if (!roster.some((s) => s.id === input.studentId)) throw notFound('Student');
  if (input.dueAt && a.dueAt && input.dueAt.getTime() <= a.dueAt.getTime()) {
    throw validation({ dueAt: ['Pick a date after the current due date'] });
  }
  await getDb()
    .insert(submissions)
    .values({
      orgId: ctx.orgId,
      assignmentId: a.id,
      studentId: input.studentId,
      status: 'opened',
      extendedDueAt: input.dueAt,
    })
    .onConflictDoUpdate({
      target: [submissions.assignmentId, submissions.studentId],
      set: { extendedDueAt: input.dueAt },
    });
  await track(ctx, 'assignments.extended');
}

export async function requestAttachmentUpload(
  ctx: TeacherContext,
  input: { filename: string; mimeType: string; sizeBytes: number },
) {
  requireFeature(ctx, 'assignments');
  const created = await createFileRecord({
    orgId: ctx.orgId,
    ownerId: ctx.userId,
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    purpose: 'assignment',
    feature: 'assignments',
  });
  return {
    fileId: created.file.id,
    uploadUrl: created.uploadUrl,
    method: created.uploadMethod,
    headers: created.uploadHeaders,
  };
}

// ---------------------------------------------------------------- reads

export interface AssignmentCounts {
  assigned: number;
  submitted: number;
  late: number;
  graded: number;
  missing: number;
  returned: number;
  toGrade: number;
}

export function countStates(states: readonly WorkState[]): AssignmentCounts {
  const c: AssignmentCounts = {
    assigned: states.length,
    submitted: 0,
    late: 0,
    graded: 0,
    missing: 0,
    returned: 0,
    toGrade: 0,
  };
  for (const s of states) {
    if (s === 'submitted') c.submitted++;
    if (s === 'late') c.late++;
    if (s === 'graded') c.graded++;
    if (s === 'missing') c.missing++;
    if (s === 'returned') c.returned++;
    if (s === 'submitted' || s === 'late') c.toGrade++;
  }
  return c;
}

export async function listAssignments(ctx: TeacherContext, now = new Date()) {
  requireFeature(ctx, 'assignments');
  const db = getDb();
  const rows = (
    await db
      .select()
      .from(assignments)
      .where(and(eq(assignments.orgId, ctx.orgId), eq(assignments.teacherId, ctx.userId)))
      .orderBy(desc(assignments.createdAt))
  ).map((a) => withVisibleIntegrations(a, ctx.features));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [audience, subs, batchRows] = await Promise.all([
    db.select().from(assignmentAudiences).where(inArray(assignmentAudiences.assignmentId, ids)),
    db.select().from(submissions).where(inArray(submissions.assignmentId, ids)),
    taughtBatches(ctx, db),
  ]);
  const batchName = new Map(batchRows.map((b) => [b.id, b.name]));
  return Promise.all(
    rows.map(async (a) => {
      const roster = await assignedStudents(ctx.orgId, a.id, db);
      const mine = subs.filter((s) => s.assignmentId === a.id);
      const byStudent = new Map(mine.map((s) => [s.studentId, s]));
      const states = roster.map((r) => workState(a, byStudent.get(r.id), now));
      const aud = audience.filter((x) => x.assignmentId === a.id);
      return {
        assignment: a,
        audienceLabels: [
          ...aud.flatMap((x) => (x.batchId ? [batchName.get(x.batchId) ?? 'Batch'] : [])),
          ...(aud.some((x) => x.studentId)
            ? [`${aud.filter((x) => x.studentId).length} student${aud.filter((x) => x.studentId).length === 1 ? '' : 's'}`]
            : []),
        ],
        counts: countStates(states),
        regradeRequests: mine.filter((s) => s.regradeRequestedAt && !s.regradeResolvedAt).length,
      };
    }),
  );
}

export async function getAssignmentDetail(ctx: TeacherContext, id: string, now = new Date()) {
  requireFeature(ctx, 'assignments');
  const db = getDb();
  const a = withVisibleIntegrations(await loadOwnAssignment(ctx, id, db), ctx.features);
  const [roster, subs, audience, attachments] = await Promise.all([
    assignedStudents(ctx.orgId, id, db),
    db.select().from(submissions).where(eq(submissions.assignmentId, id)),
    db.select().from(assignmentAudiences).where(eq(assignmentAudiences.assignmentId, id)),
    attachmentsOf(ctx.orgId, a.attachmentFileIds, db),
  ]);
  const byStudent = new Map(subs.map((s) => [s.studentId, s]));
  const rows = roster.map((student) => {
    const submission = byStudent.get(student.id) ?? null;
    return { student, submission, state: workState(a, submission, now) };
  });
  return {
    assignment: a,
    rows,
    counts: countStates(rows.map((r) => r.state)),
    batchIds: audience.flatMap((x) => (x.batchId ? [x.batchId] : [])),
    studentIds: audience.flatMap((x) => (x.studentId ? [x.studentId] : [])),
    attachments,
  };
}

export async function attachmentsOf(orgId: string, ids: readonly string[], db: Db = getDb()) {
  if (!ids.length) return [];
  return db
    .select({ id: files.id, filename: files.filename, mimeType: files.mimeType, sizeBytes: files.sizeBytes })
    .from(files)
    .where(and(eq(files.orgId, orgId), inArray(files.id, [...ids]), eq(files.status, 'ready')))
    .orderBy(asc(files.filename));
}

/** Options for the create/edit form: batches and students the teacher teaches, their recent classes. */
export async function assignmentFormOptions(ctx: TeacherContext) {
  requireFeature(ctx, 'assignments');
  const db = getDb();
  const batchRows = await taughtBatches(ctx, db);
  const members = await studentsOfBatches(
    ctx.orgId,
    batchRows.map((b) => b.id),
    db,
  );
  const studentsById = new Map<
    string,
    { id: string; name: string; batchNames: string[]; batchIds: string[]; hasAccount: boolean }
  >();
  for (const m of members) {
    const batch = batchRows.find((b) => b.id === m.batchId)?.name ?? '';
    const existing = studentsById.get(m.id);
    if (existing) {
      existing.batchNames.push(batch);
      existing.batchIds.push(m.batchId);
    } else {
      studentsById.set(m.id, {
        id: m.id,
        name: m.name,
        batchNames: [batch],
        batchIds: [m.batchId],
        hasAccount: m.userId !== null,
      });
    }
  }
  const classRows = ctx.features.has('scheduling')
    ? await db
        .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
        .from(classes)
        .where(and(eq(classes.orgId, ctx.orgId), eq(classes.teacherId, ctx.userId)))
        .orderBy(desc(classes.startsAt))
        .limit(30)
    : [];
  return {
    batches: batchRows.map((b) => ({
      ...b,
      size: members.filter((m) => m.batchId === b.id).length,
    })),
    students: [...studentsById.values()].sort((x, y) => x.name.localeCompare(y.name)),
    classes: classRows,
    difficulty: ctx.features.has('difficulty'),
  };
}

/** Batch names (of the teacher's batches) per student, for chips in tables. */
export async function studentBatchNames(ctx: TeacherContext, studentIds: readonly string[]) {
  requireFeature(ctx, 'assignments');
  const db = getDb();
  const batchRows = await taughtBatches(ctx, db);
  const members = await studentsOfBatches(
    ctx.orgId,
    batchRows.map((b) => b.id),
    db,
  );
  const wanted = new Set(studentIds);
  const out: Record<string, string[]> = {};
  for (const m of members) {
    if (!wanted.has(m.id)) continue;
    const name = batchRows.find((b) => b.id === m.batchId)?.name;
    if (!name) continue;
    (out[m.id] ??= []).push(name);
  }
  return out;
}

/** Names of the given batches (only batches the teacher can see), in name order. */
export async function taughtBatchNames(ctx: TeacherContext, batchIds: readonly string[]) {
  requireFeature(ctx, 'assignments');
  if (!batchIds.length) return [];
  const rows = await taughtBatches(ctx);
  return rows.filter((b) => batchIds.includes(b.id)).map((b) => b.name);
}

/** Titles and start times of classes in the workspace (for "Class and topics" cells and chips). */
export async function classSummaries(
  ctx: TeacherContext,
  classIds: readonly string[],
): Promise<Record<string, { title: string; startsAt: Date }>> {
  requireFeature(ctx, 'assignments');
  const ids = [...new Set(classIds)];
  if (!ids.length) return {};
  const rows = await getDb()
    .select({ id: classes.id, title: classes.title, startsAt: classes.startsAt })
    .from(classes)
    .where(and(eq(classes.orgId, ctx.orgId), inArray(classes.id, ids)));
  return Object.fromEntries(rows.map((r) => [r.id, { title: r.title, startsAt: r.startsAt }]));
}
