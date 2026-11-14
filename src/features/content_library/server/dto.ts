import 'server-only';
import type { TeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import type { TeacherBatch } from './audience';
import type { ClassOption, LibraryRow, SyllabusTree } from './items';
import type { BatchDTO, ClassDTO, LibraryFlags, LibraryItemDTO, SyllabusDTO } from '../components/types';

/** Server → client conversions for the library pages. */

export function flagsOf(ctx: TeacherContext): LibraryFlags {
  return {
    difficultyOn: isEnabled(ctx, 'difficulty'),
    quizzesOn: isEnabled(ctx, 'quizzes'),
    aiOn: isEnabled(ctx, 'ai_content'),
    assignmentsOn: isEnabled(ctx, 'assignments'),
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
