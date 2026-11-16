import 'server-only';
import { getSyllabusPickerData } from '@/features/syllabus';
import type { TeacherContext } from '@/lib/context';
import { formatDate } from '@/lib/dates';
import { isEnabled } from '@/lib/features';
import { materialOptions } from '../server/material';
import { assignmentFormOptions, getAssignmentDetail } from '../server/teacher';
import { defaultDueAt, timeZoneNote } from '../zoned-time';
import type { AssignmentFormInitial, AssignmentFormOptions } from './assignment-form';
import { reminderHours } from './format';

/** Builds the props of <AssignmentForm> for the new and edit pages. */
export async function formOptions(ctx: TeacherContext): Promise<AssignmentFormOptions> {
  const syllabusOn = isEnabled(ctx, 'syllabus');
  const [o, syllabus, material] = await Promise.all([
    assignmentFormOptions(ctx),
    syllabusOn ? getSyllabusPickerData(ctx) : Promise.resolve(null),
    isEnabled(ctx, 'content_library') ? materialOptions(ctx) : Promise.resolve(null),
  ]);
  return {
    batches: o.batches.map((b) => ({ id: b.id, name: b.name, size: b.size })),
    students: o.students.map((s) => ({ id: s.id, name: s.name, batchIds: s.batchIds, batchNames: s.batchNames })),
    classes: o.classes.map((c) => ({
      id: c.id,
      label: `${c.title} · ${formatDate(c.startsAt, { timeZone: ctx.timeZone })}`,
    })),
    difficulty: o.difficulty,
    aiDraft: isEnabled(ctx, 'ai_content'),
    syllabus,
    material: material
      ? material.map((m) => ({ id: m.id, title: m.title, typeLabel: m.typeLabel, draft: m.draft }))
      : null,
    timeZone: ctx.timeZone,
    timeZoneNote: timeZoneNote(ctx.timeZone),
  };
}

/** Drops links the form can't show (e.g. material deleted since), so saving doesn't fail on them. */
function linkable(options: AssignmentFormOptions, ids: readonly string[]): string[] {
  if (!options.material) return [...ids];
  const known = new Set(options.material.map((m) => m.id));
  return ids.filter((id) => known.has(id));
}

export function newAssignmentInitial(options: AssignmentFormOptions, classId: string | null): AssignmentFormInitial {
  const due = defaultDueAt(new Date(), options.timeZone);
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
      subjectId: null,
      chapterId: null,
      topicIds: [],
      contentItemIds: [],
      attachmentFileIds: [],
      rubric: null,
      remindBeforeHours: 24,
    },
    attachments: [],
  };
}

export async function editAssignmentInitial(
  ctx: TeacherContext,
  id: string,
  options: AssignmentFormOptions,
): Promise<AssignmentFormInitial & { title: string }> {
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
      subjectId: a.subjectId,
      chapterId: a.chapterId,
      topicIds: a.topicIds,
      contentItemIds: linkable(options, a.contentItemIds),
      attachmentFileIds: a.attachmentFileIds,
      rubric: a.rubric,
      remindBeforeHours: reminderHours(a.dueAt, a.remindAt),
    },
    attachments: d.attachments.map((f) => ({ fileId: f.id, name: f.filename, size: f.sizeBytes })),
  };
}
