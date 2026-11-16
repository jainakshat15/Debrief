import 'server-only';
import { cache } from 'react';
import type { StudentContext } from '@/lib/context';
import { studentFeaturesFor } from '@/lib/features/engine';
import { classWork, type ClassWorkItem } from './class-work';
import { studentClassExtras, type StudentTodo, type VisibleSummary } from './todos';

/**
 * "n of m done in this class" for a student (home class cards, the class page header and "Shared with you").
 * What counts, each only when the class teacher has the feature's student side and the portal on:
 *
 * | Item | Feature | Done when |
 * |---|---|---|
 * | assignment set for the class | assignments | handed in (or marked) |
 * | quiz shared for the class | quizzes | taken |
 * | study material shared for the class | content_library | opened (or marked done) |
 * | the class summary, once shared | summaries | read ("Mark as read" / "Open summary") |
 * | each class to-do for the student | summaries | ticked off |
 */

export interface ClassProgress {
  done: number;
  total: number;
  work: ClassWorkItem[];
  summary: VisibleSummary | null;
  todos: StudentTodo[];
}

const sideOf = cache((teacherId: string, orgId: string) => studentFeaturesFor({ teacherId, orgId }));

const WORK_FEATURES = ['assignments', 'quizzes', 'content_library'] as const;

/** Null when the class teacher has the portal off (the student sees nothing of theirs in /learn). */
export const classProgress = cache(
  async (ctx: StudentContext, classId: string, orgId: string, teacherId: string): Promise<ClassProgress | null> => {
    const side = await sideOf(teacherId, orgId);
    if (!side.portal) return null;
    const [work, extras] = await Promise.all([
      WORK_FEATURES.some((k) => side.features.has(k))
        ? classWork(ctx, { classId, orgId, features: side.features })
        : Promise.resolve([]),
      side.features.has('summaries') ? studentClassExtras(ctx) : Promise.resolve({ todos: [], summaries: [] }),
    ]);
    const summary = extras.summaries.find((s) => s.classId === classId) ?? null;
    const todos = extras.todos.filter((t) => t.classId === classId);
    const total = work.length + (summary ? 1 : 0) + todos.length;
    const done =
      work.filter((w) => w.done).length + (summary?.read ? 1 : 0) + todos.filter((t) => t.done).length;
    return { done, total, work, summary, todos };
  },
);
