import 'server-only';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { classActionItems, contentProgress, quizAttempts } from '@/db/schema';
import { listStudentWork } from '@/features/assignments';
import { loadStudentItems } from '@/features/content_library';
import type { StudentContext } from '@/lib/context';
import { getDb } from '@/lib/db';
import { studentFeaturesFor } from '@/lib/features/engine';
import { loadStudentClass } from '@/features/recording';
import { sectionsOf } from './service';

/** One thing shared with the student for this class that has a due date (the strip above the summary player). */
export interface DueItem {
  kind: 'assignment' | 'content' | 'quiz' | 'todo';
  id: string;
  title: string;
  dueAt: string;
  done: boolean;
  href: string | null;
}

/**
 * Items with a due date the student has for this class, soonest first: assignments of the class (assignments on),
 * content and quizzes shared for the class (content_library / quizzes on), and the summary's to-dos for them or for
 * everyone (Action items section on). Each source is checked against the class teacher's **student side**
 * (`studentSide().features`, empty when the teacher's portal is off). Optional integrations: summaries does not
 * depend on assignments or content_library, so their APIs are only called when the feature is on.
 */
export async function studentDueItems(ctx: StudentContext, classId: string): Promise<DueItem[]> {
  const { cls, studentId } = await loadStudentClass(ctx, classId, 'summaries');
  const { features } = await studentFeaturesFor({ teacherId: cls.teacherId, orgId: cls.orgId });
  const out: DueItem[] = [];

  if (features.has('assignments')) {
    for (const w of await listStudentWork(ctx)) {
      if (w.assignment.classId !== cls.id || w.assignment.orgId !== cls.orgId || !w.assignment.dueAt) continue;
      out.push({
        kind: 'assignment',
        id: w.assignment.id,
        title: w.assignment.title,
        dueAt: w.assignment.dueAt.toISOString(),
        done: w.state === 'submitted' || w.state === 'late' || w.state === 'graded',
        href: `/learn/assignments/${w.assignment.id}`,
      });
    }
  }

  if (features.has('content_library')) {
    const shared = (await loadStudentItems(ctx)).filter(
      (s) => s.item.orgId === cls.orgId && (s.share.classId === cls.id || s.item.classId === cls.id) && s.share.dueAt,
    );
    if (shared.length) {
      const ids = shared.map((s) => s.item.id);
      const [progress, attempts] = await Promise.all([
        getDb()
          .select({ itemId: contentProgress.contentItemId })
          .from(contentProgress)
          .where(and(eq(contentProgress.studentId, studentId), inArray(contentProgress.contentItemId, ids), eq(contentProgress.status, 'done'))),
        getDb()
          .select({ itemId: quizAttempts.contentItemId })
          .from(quizAttempts)
          .where(and(eq(quizAttempts.studentId, studentId), inArray(quizAttempts.contentItemId, ids), isNotNull(quizAttempts.submittedAt))),
      ]);
      const done = new Set([...progress, ...attempts].map((p) => p.itemId));
      for (const s of shared) {
        const quiz = s.item.type === 'quiz';
        out.push({
          kind: quiz ? 'quiz' : 'content',
          id: s.item.id,
          title: s.item.title,
          dueAt: (s.share.dueAt as Date).toISOString(),
          done: done.has(s.item.id),
          href: quiz ? `/learn/quizzes/${s.item.id}` : `/learn/content/${s.item.id}`,
        });
      }
    }
  }

  if (sectionsOf(cls.sections).todos) {
    const todos = await getDb()
      .select()
      .from(classActionItems)
      .where(
        and(
          eq(classActionItems.orgId, cls.orgId),
          eq(classActionItems.classId, cls.id),
          eq(classActionItems.audience, 'student'),
          isNotNull(classActionItems.dueAt),
          or(isNull(classActionItems.studentId), eq(classActionItems.studentId, studentId)),
        ),
      );
    for (const t of todos) {
      out.push({ kind: 'todo', id: t.id, title: t.text, dueAt: (t.dueAt as Date).toISOString(), done: !!t.doneAt, href: null });
    }
  }
  return out.sort((a, b) => Number(a.done) - Number(b.done) || a.dueAt.localeCompare(b.dueAt));
}
