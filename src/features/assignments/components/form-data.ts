import 'server-only';
import type { TeacherContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { assignmentFormOptions, getAssignmentDetail } from '../server/teacher';
import type { AssignmentFormInitial, AssignmentFormOptions } from './assignment-form';
import { reminderHours } from './format';

/** Builds the props of <AssignmentForm> for the new and edit pages. */
export async function formOptions(ctx: TeacherContext): Promise<AssignmentFormOptions> {
  const o = await assignmentFormOptions(ctx);
  return {
    batches: o.batches.map((b) => ({ id: b.id, name: b.name, size: b.size })),
    students: o.students.map((s) => ({ id: s.id, name: s.name, batchIds: s.batchIds, batchNames: s.batchNames })),
    classes: o.classes.map((c) => ({
      id: c.id,
      label: `${c.title} · ${formatDate(c.startsAt, { timeZone: ctx.timeZone })}`,
    })),
    difficulty: o.difficulty,
  };
}

export function newAssignmentInitial(options: AssignmentFormOptions, classId: string | null): AssignmentFormInitial {
  const due = new Date(Date.now() + 5 * 86_400_000);
  due.setHours(23, 59, 0, 0);
  return {
    values: {
      title: '',
      instructions: '',
      batchIds: options.batches.map((b) => b.id),
      studentIds: [],
      dueAt: due.toISOString(),
      marks: 20,
      allowText: true,
      allowFiles: true,
      maxFiles: 5,
      maxFileMb: 20,
      fileKinds: [],
      allowLate: false,
      lateUntil: null,
      latePenaltyPct: 10,
      difficulty: options.difficulty ? 'medium' : null,
      classId: classId && options.classes.some((c) => c.id === classId) ? classId : null,
      topicIds: [],
      attachmentFileIds: [],
      rubric: null,
      remindBeforeHours: 24,
    },
    attachments: [],
  };
}

export async function editAssignmentInitial(ctx: TeacherContext, id: string): Promise<AssignmentFormInitial & { title: string }> {
  const d = await getAssignmentDetail(ctx, id);
  const a = d.assignment;
  return {
    id: a.id,
    status: a.status,
    title: a.title,
    values: {
      title: a.title,
      instructions: a.instructions ?? '',
      batchIds: d.batchIds,
      studentIds: d.studentIds,
      dueAt: a.dueAt?.toISOString() ?? null,
      marks: a.marks,
      allowText: a.allowText,
      allowFiles: a.allowFiles,
      maxFiles: a.maxFiles,
      maxFileMb: a.maxFileMb,
      fileKinds: a.fileKinds,
      allowLate: a.allowLate,
      lateUntil: a.lateUntil?.toISOString() ?? null,
      latePenaltyPct: a.latePenaltyPct,
      difficulty: a.difficulty,
      classId: a.classId,
      topicIds: a.topicIds,
      attachmentFileIds: a.attachmentFileIds,
      rubric: a.rubric,
      remindBeforeHours: reminderHours(a.dueAt, a.remindAt),
    },
    attachments: d.attachments.map((f) => ({ fileId: f.id, name: f.filename, size: f.sizeBytes })),
  };
}
