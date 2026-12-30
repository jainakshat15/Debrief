import 'server-only';
import type { AssignmentOverviewRow } from '@/features/assignments';
import type { TeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { TeacherBatch } from './audience';
import type { ClassOption, LibraryRow, SyllabusTree } from './items';
import type {
  BatchDTO,
  ClassDTO,
  LibraryAssignmentDTO,
  LibraryFlags,
  LibraryItemDTO,
  SyllabusDTO,
} from '../components/types';

/** Server → client conversions for the library pages. */

export function flagsOf(ctx: TeacherContext): LibraryFlags {
  return {
    difficultyOn: isEnabled(ctx, 'difficulty'),
    quizzesOn: isEnabled(ctx, 'quizzes'),
    aiOn: isEnabled(ctx, 'ai_content'),
    assignmentsOn: isEnabled(ctx, 'assignments'),
    portalOn: isEnabled(ctx, 'student_portal'),
  };
}

export function toItemDTO(row: LibraryRow, difficultyOn: boolean): LibraryItemDTO {
  const state = row.generation?.state;
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    source: row.source,
    status: row.status,
    difficulty: difficultyOn ? row.difficulty : null,
    subjectId: row.subjectId,
    chapterId: row.chapterId,
    topicIds: row.topicIds,
    topicNames: row.topicNames,
    classId: row.classId,
    classTitle: row.classTitle,
    phase: row.phase,
    batches: row.batches,
    audience: row.audience,
    done: row.done,
    opened: row.opened,
    count: row.count,
    averagePercent: row.averagePercent,
    generating:
      state === 'queued' || state === 'running' || state === 'failed' || state === 'skipped' ? state : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSyllabusDTO(tree: SyllabusTree): SyllabusDTO {
  return tree;
}

export function toClassDTO(c: ClassOption): ClassDTO {
  return { ...c, startsAt: c.startsAt.toISOString() };
}

export function toBatchDTO(b: TeacherBatch): BatchDTO {
  return b;
}

/** An assignment as a library row; names come from what the page already loaded (syllabus, classes, batches). */
export function toAssignmentDTO(
  row: AssignmentOverviewRow,
  refs: { syllabus: SyllabusTree; classes: readonly ClassOption[]; batches: readonly TeacherBatch[] },
): LibraryAssignmentDTO {
  const topicName = new Map(
    refs.syllabus.subjects.flatMap((s) =>
      s.chapters.flatMap((c) => c.topics.map((t) => [t.id, t.name] as const)),
    ),
  );
  return {
    id: row.id,
    type: 'assignment',
    title: row.title,
    source: 'manual',
    status: row.status === 'draft' ? 'draft' : 'shared',
    closed: row.status === 'closed',
    difficulty: row.difficulty,
    subjectId: row.subjectId,
    chapterId: row.chapterId,
    topicIds: row.topicIds,
    topicNames: row.topicIds.flatMap((id) => topicName.get(id) ?? []),
    classId: row.classId,
    classTitle: refs.classes.find((c) => c.id === row.classId)?.title ?? null,
    phase: null,
    batches: row.batchIds.flatMap((id) => {
      const b = refs.batches.find((x) => x.id === id);
      return b ? [{ id: b.id, name: b.name }] : [];
    }),
    audience: row.status === 'draft' ? 0 : row.assigned,
    done: row.handedIn,
    opened: row.handedIn,
    count: null,
    averagePercent: row.averagePercent,
    generating: null,
    toGrade: row.toGrade,
    marks: row.marks,
    dueAt: row.dueAt?.toISOString() ?? null,
    files: row.files,
    material: row.material,
    createdAt: row.createdAt.toISOString(),
  };
}
