import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { loadOr, studentPage } from '@/features/content_library/page-guards';
import { QuizRunner } from '@/features/quizzes/components/quiz-runner';
import { getAttemptView } from '@/features/quizzes/server/attempts';

export const metadata: Metadata = { title: 'Quiz' };

export default function TakeQuizPage({ params }: PageProps<'/learn/quizzes/[itemId]/take/[attemptId]'>) {
  return (
    <Suspense fallback={<SkeletonPage label="Loading your quiz" />}>
      <TakeQuiz params={params} />
    </Suspense>
  );
}

async function TakeQuiz({ params }: { params: Promise<{ itemId: string; attemptId: string }> }) {
  const { itemId, attemptId } = await params;
  const guard = await studentPage(`/learn/quizzes/${itemId}/take/${attemptId}`, [
    'content_library',
    'quizzes',
  ]);
  if (!guard.ok) return guard.node;
  const loaded = await loadOr(() => getAttemptView(guard.ctx, attemptId), 'student');
  if (!loaded.ok) return loaded.node;
  const view = loaded.data;
  if (view.itemId !== itemId) notFound();
  if (view.status !== 'in_progress') redirect(`/learn/quizzes/${itemId}/results/${attemptId}`);
  return (
    <Page width="narrow">
      <PageHeader title={view.title} description={view.instructions ?? undefined} />
      <QuizRunner mode="attempt" view={view} />
    </Page>
  );
}
