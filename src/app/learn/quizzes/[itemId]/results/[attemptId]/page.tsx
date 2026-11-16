import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { isAppError } from '@/lib/errors';
import { ScoreByDifficulty } from '@/features/difficulty/ui';
import { loadOr, studentPage } from '@/features/content_library/page-guards';
import { QuizResultView } from '@/features/quizzes/components/quiz-result-view';
import { getAttemptResult, type AttemptResult } from '@/features/quizzes/server/attempts';
import type { StudentContext } from '@/lib/context';

export const metadata: Metadata = { title: 'Quiz results' };

/** The result, or `open` when the attempt is still running ("Finish the quiz first"). */
async function loadResult(
  ctx: StudentContext,
  attemptId: string,
): Promise<{ kind: 'open' } | { kind: 'done'; result: AttemptResult }> {
  try {
    return { kind: 'done', result: await getAttemptResult(ctx, attemptId) };
  } catch (error) {
    if (isAppError(error) && error.code === 'CONFLICT') return { kind: 'open' };
    throw error;
  }
}

export default function QuizResultsPage({
  params,
}: PageProps<'/learn/quizzes/[itemId]/results/[attemptId]'>) {
  return (
    <Suspense fallback={<SkeletonPage label="Loading your results" />}>
      <QuizResults params={params} />
    </Suspense>
  );
}

async function QuizResults({ params }: { params: Promise<{ itemId: string; attemptId: string }> }) {
  const { itemId, attemptId } = await params;
  const guard = await studentPage(`/learn/quizzes/${itemId}/results/${attemptId}`, [
    'content_library',
    'quizzes',
  ]);
  if (!guard.ok) return guard.node;
  const loaded = await loadOr(() => loadResult(guard.ctx, attemptId), 'student');
  if (!loaded.ok) return loaded.node;
  if (loaded.data.kind === 'open') redirect(`/learn/quizzes/${itemId}/take/${attemptId}`);
  const { result } = loaded.data;
  if (result.itemId !== itemId) notFound();
  return (
    <Page width="narrow">
      <PageHeader
        backHref={`/learn/quizzes/${itemId}`}
        backLabel="Quiz"
        title={result.title}
        description={
          result.submittedAt
            ? `Submitted ${formatDateTime(result.submittedAt, { timeZone: guard.ctx.timeZone })}`
            : undefined
        }
      />
      <QuizResultView
        result={result}
        scoreByDifficulty={
          result.byDifficulty ? <ScoreByDifficulty scores={result.byDifficulty} enabled /> : undefined
        }
      />
    </Page>
  );
}
