import 'server-only';
import type { TeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import { ScoreByDifficulty } from '@/features/difficulty/ui';
import { getStudentScoreByDifficulty } from '../server/results';

/**
 * Teacher student-profile block "Score by difficulty" (for student_insights; wrap it in your own Card). Server
 * component; renders nothing when quizzes or difficulty is off, or when the student has no scored questions with a
 * level yet. Kept free of the `@/components/ui` barrel because the quizzes index is also loaded by jobs and the seed
 * outside Next.
 */
export async function StudentScoreByDifficulty({
  ctx,
  studentId,
  title = 'Score by difficulty',
}: {
  ctx: TeacherContext;
  studentId: string;
  title?: string | null;
}) {
  if (!isEnabled(ctx, 'quizzes') || !isEnabled(ctx, 'difficulty')) return null;
  const scores = await getStudentScoreByDifficulty(ctx, studentId);
  if (!scores) return null;
  return (
    <section className="grid gap-3" aria-label={title ?? 'Score by difficulty'}>
      {title ? (
        <div className="grid gap-0.5">
          <h3 className="text-h4 text-ink">{title}</h3>
          <p className="text-caption text-ink-3">
            Share of quiz questions answered right at each level, across every quiz this student finished with you.
          </p>
        </div>
      ) : null}
      <ScoreByDifficulty scores={scores} enabled />
    </section>
  );
}
