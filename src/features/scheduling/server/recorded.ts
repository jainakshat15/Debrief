import 'server-only';
import { classBatches, classes, classInvites, type MeetingPlatform } from '@/db/schema';
import type { TeacherContext } from '@/lib/context';
import { withTransaction } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { requireFeature } from '@/lib/features';
import { detectMeetingPlatform } from '@/lib/recall/meeting-url';
import { track } from '@/lib/usage';
import { studentsOfBatches, type ClassRow } from './queries';
import { assertBatchesInOrg, assertStudentsInOrg, resolveSyllabus } from './service';

export interface RecordedClassInput {
  title: string;
  batchIds: readonly string[];
  /** Extra students on top of the batches. */
  studentIds?: readonly string[];
  /** Batch students who are not expected in this class. */
  excludedStudentIds?: readonly string[];
  subjectId?: string | null;
  chapterId?: string | null;
  startsAt: Date;
  durationMin: number;
  meetingUrl?: string | null;
  recordingSource: 'link' | 'upload' | 'extension';
}

/**
 * A class for a recording that is already happening ("Record by link") or already happened ("Upload a recording").
 * Unlike `createClass` there are no clash checks, invites, reminders or calendar e-mails: the class page just
 * needs the batch, subject › chapter and the expected students (the roster attendance is matched against).
 * Used by the recording feature; the caller sends the bot or attaches the upload right after.
 */
export async function createRecordedClass(ctx: TeacherContext, input: RecordedClassInput): Promise<ClassRow> {
  requireFeature(ctx, 'scheduling');
  const { row, invited } = await withTransaction(async (tx) => {
    const batchRows = await assertBatchesInOrg(ctx.orgId, input.batchIds, tx);
    const extra = [...new Set(input.studentIds ?? [])];
    await assertStudentsInOrg(ctx.orgId, extra, tx);
    const syllabus = await resolveSyllabus(
      ctx,
      { subjectId: input.subjectId, chapterId: input.chapterId, topicIds: [] },
      tx,
    );
    const fromBatches = await studentsOfBatches(
      ctx.orgId,
      batchRows.map((b) => b.id),
      tx,
    );
    const excluded = new Set(input.excludedStudentIds ?? []);
    // An empty roster is allowed (the assistant can record a meeting before the teacher says who it is for).
    const invitees = [...new Set([...fromBatches, ...extra])].filter((id) => !excluded.has(id));
    const meetingUrl = input.meetingUrl || null;
    const platform: MeetingPlatform | null = meetingUrl ? detectMeetingPlatform(meetingUrl) : null;
    const [row] = await tx
      .insert(classes)
      .values({
        orgId: ctx.orgId,
        teacherId: ctx.userId,
        title: input.title,
        startsAt: input.startsAt,
        durationMin: input.durationMin,
        timeZone: ctx.timeZone,
        meetingUrl,
        meetingPlatform: platform,
        recordingSource: input.recordingSource,
        subjectId: syllabus.subjectId,
        chapterId: syllabus.chapterId,
        status: 'scheduled',
      })
      .returning();
    if (!row) throw new AppError('INTERNAL');
    if (batchRows.length)
      await tx
        .insert(classBatches)
        .values(batchRows.map((b) => ({ classId: row.id, batchId: b.id, orgId: ctx.orgId })));
    if (invitees.length)
      await tx
        .insert(classInvites)
        .values(invitees.map((studentId) => ({ classId: row.id, studentId, orgId: ctx.orgId, sentAt: null })));
    return { row, invited: invitees.length };
  });
  await track(ctx, 'scheduling.class_recorded', { source: input.recordingSource, invited });
  return row;
}
