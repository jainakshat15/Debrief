import 'server-only';
import { cache } from 'react';
import { listStudentWork, type WorkState } from '@/features/assignments';
import { listStudentContent, loadStudentItems } from '@/features/content_library';
import { listStudentQuizzes } from '@/features/quizzes';
import type { StudentContext } from '@/lib/context';
import type { FeatureKey } from '@/lib/features/keys';

/**
 * "Shared with you" on a student's class page (Overview tab): every assignment, quiz and piece of study material
 * the class teacher shared for this class, soonest deadline first, with the student's own state — and how many of
 * them are done. Built on the owning features' public APIs; each kind only appears when the class teacher has that
 * feature's student side on (`features` = the class teacher's student-side features).
 */

export type ClassWorkKind = 'assignment' | 'quiz' | 'content';
export type ClassWorkState =
  'done' | 'submitted' | 'graded' | 'todo' | 'overdue' | 'redo' | 'in_progress' | 'opened' | 'new' | 'closed';

export interface ClassWorkItem {
  id: string;
  kind: ClassWorkKind;
  /** Content type for study material ("notes", "flashcards"…); null for assignments and quizzes. */
  contentType: string | null;
  title: string;
  dueAt: Date | null;
  /** Marks available (null = not marked). */
  marks: number | null;
  /** The student's marks once marked (assignments) or best % (quizzes). */
  score: { kind: 'marks'; value: number } | { kind: 'percent'; value: number } | null;
  state: ClassWorkState;
  /** Counts toward "x of y done in this class". */
  done: boolean;
  /** Not done and past its deadline. */
  late: boolean;
  message: string | null;
  teacherName: string;
  href: string;
}

const ASSIGNMENT_STATE: Record<WorkState, ClassWorkState> = {
  assigned: 'todo',
  missing: 'overdue',
  returned: 'redo',
  submitted: 'submitted',
  late: 'submitted',
  graded: 'graded',
};

// Student-wide lists, loaded once per request however many classes ask (home cards, class page header + Overview).
const studentWorkOnce = cache((ctx: StudentContext) => listStudentWork(ctx));
const sharedItemsOnce = cache((ctx: StudentContext) => loadStudentItems(ctx, { kind: 'all' }));
const studentQuizzesOnce = cache((ctx: StudentContext) => listStudentQuizzes(ctx));
const studentContentOnce = cache((ctx: StudentContext) => listStudentContent(ctx));

export async function classWork(
  ctx: StudentContext,
  { classId, orgId, features }: { classId: string; orgId: string; features: ReadonlySet<FeatureKey> },
  now: Date = new Date(),
): Promise<ClassWorkItem[]> {
  const content = features.has('content_library');
  const quizzes = content && features.has('quizzes');
  const [work, shared] = await Promise.all([
    features.has('assignments') ? studentWorkOnce(ctx) : Promise.resolve([]),
    content ? sharedItemsOnce(ctx) : Promise.resolve([]),
  ]);
  const forClass = shared.filter(
    (s) => s.item.orgId === orgId && (s.share.classId === classId || s.item.classId === classId),
  );
  const shareOf = new Map(forClass.map((s) => [s.item.id, s]));
  const hasQuiz = quizzes && forClass.some((s) => s.item.type === 'quiz');
  const hasContent = forClass.some((s) => s.item.type !== 'quiz');
  const [quizRows, contentRows] = await Promise.all([
    hasQuiz ? studentQuizzesOnce(ctx) : Promise.resolve([]),
    hasContent ? studentContentOnce(ctx) : Promise.resolve([]),
  ]);

  const out: ClassWorkItem[] = [];
  for (const { assignment: a, submission, state, teacherName } of work) {
    if (a.classId !== classId || a.orgId !== orgId || a.status === 'draft') continue;
    const st = ASSIGNMENT_STATE[state];
    out.push({
      id: a.id,
      kind: 'assignment',
      contentType: null,
      title: a.title,
      dueAt: submission?.extendedDueAt ?? a.dueAt,
      marks: a.marks > 0 ? a.marks : null,
      score:
        state === 'graded' && submission?.score != null ? { kind: 'marks', value: submission.score } : null,
      state: st,
      done: st === 'submitted' || st === 'graded',
      late: false,
      message: null,
      teacherName,
      href: `/learn/assignments/${a.id}`,
    });
  }
  for (const q of quizRows) {
    const s = shareOf.get(q.itemId);
    if (!s) continue;
    out.push({
      id: q.itemId,
      kind: 'quiz',
      contentType: null,
      title: q.title,
      dueAt: q.dueAt,
      marks: q.totalMarks > 0 ? q.totalMarks : null,
      score: q.bestPercent !== null ? { kind: 'percent', value: q.bestPercent } : null,
      state: q.state === 'todo' ? 'todo' : q.state,
      done: q.state === 'done',
      late: false,
      message: s.share.message,
      teacherName: q.teacherName,
      href: q.inProgressAttemptId
        ? `/learn/quizzes/${q.itemId}/take/${q.inProgressAttemptId}`
        : `/learn/quizzes/${q.itemId}`,
    });
  }
  for (const c of contentRows) {
    const s = shareOf.get(c.id);
    if (!s) continue;
    out.push({
      id: c.id,
      kind: 'content',
      contentType: c.type,
      title: c.title,
      dueAt: c.dueAt,
      marks: null,
      score: null,
      state: c.progress === 'done' ? 'done' : c.progress === 'opened' ? 'opened' : 'new',
      // Study material counts as done once the student opened it (no marks, nothing to hand in).
      done: c.progress === 'done' || c.progress === 'opened',
      late: false,
      message: c.message,
      teacherName: c.teacherName,
      href: `/learn/content/${c.id}`,
    });
  }
  for (const w of out) w.late = !w.done && w.dueAt !== null && w.dueAt.getTime() < now.getTime();
  return out.sort(
    (a, b) =>
      (a.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER),
  );
}
