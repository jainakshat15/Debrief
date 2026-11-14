import 'server-only';
import { Card, CardBody, CardHeader } from '@/components/ui';
import type { TeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features';
import { ScoreByDifficulty } from '@/features/difficulty/components/score-by-difficulty';
import { getStudentScoreByDifficulty } from '../server/results';

/**
 * Teacher student-profile card "Score by difficulty" (used by student_insights). Server component; renders nothing when
 * quizzes or difficulty is off, or when the student has no scored quiz questions with a level yet.
 */
export async function StudentScoreByDifficulty({
  ctx,
  studentId,
  title = 'Score by difficulty',
}: {
  ctx: TeacherContext;
  studentId: string;
  title?: string;
}) {
  if (!isEnabled(ctx, 'quizzes') || !isEnabled(ctx, 'difficulty')) return null;
  const scores = await getStudentScoreByDifficulty(ctx, studentId);
  if (!scores) return null;
  return (
    <Card>
      <CardHeader
        title={title}
        info="Share of quiz questions answered right at each level, across every quiz this student has finished with you."
      />
      <CardBody>
        <ScoreByDifficulty scores={scores} enabled />
      </CardBody>
    </Card>
  );
}
