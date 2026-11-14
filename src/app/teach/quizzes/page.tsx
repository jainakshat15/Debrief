import { ClipboardCheck, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import NextLink from 'next/link';
import { Suspense } from 'react';
import { Button, Page, PageHeader, SkeletonPage } from '@/components/ui';
import { teacherPage } from '@/features/content_library/page-guards';
import { countUngradedQuizAnswers, listTeacherQuizzes } from '@/features/quizzes';
import { QuizList, type QuizListRow } from '@/features/quizzes/components/quiz-list';

export const metadata: Metadata = { title: 'Quizzes' };

export default function QuizzesPage({ searchParams }: PageProps<'/teach/quizzes'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Quizzes searchParams={searchParams} />
    </Suspense>
  );
}

async function Quizzes({ searchParams }: { searchParams: PageProps<'/teach/quizzes'>['searchParams'] }) {
  const guard = await teacherPage('/teach/quizzes', ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const sp = await searchParams;
  const show = sp.show === 'grading' || sp.show === 'draft' || sp.show === 'closed' ? sp.show : 'all';
  const [quizzes, toGrade] = await Promise.all([listTeacherQuizzes(ctx), countUngradedQuizAnswers(ctx)]);
  const rows: QuizListRow[] = quizzes.map((q) => ({
    itemId: q.itemId,
    title: q.title,
    status: q.status,
    questionCount: q.questionCount,
    timeLabel: q.timeLabel,
    overall: q.overall,
    mix: q.mix,
    shared: q.shared,
    submitted: q.submitted,
    needsGrading: q.needsGrading,
    averagePercent: q.averagePercent,
    closed: q.closedAt !== null,
    updatedAt: q.updatedAt.toISOString(),
    source: q.source,
  }));
  return (
    <Page>
      <PageHeader
        title="Quizzes"
        description="Timed quizzes with auto-marking. See who took them, how they did, and grade long answers."
        actions={
          <>
            {toGrade > 0 ? (
              <Button asChild iconLeft={<ClipboardCheck />}>
                <NextLink href="/teach/quizzes/grading">
                  Grade {toGrade} answer{toGrade === 1 ? '' : 's'}
                </NextLink>
              </Button>
            ) : null}
            <Button asChild variant="primary" iconLeft={<Plus />}>
              <NextLink href="/teach/quizzes/new">New quiz</NextLink>
            </Button>
          </>
        }
      />
      <QuizList rows={rows} difficultyOn={ctx.features.has('difficulty')} initialShow={show} />
    </Page>
  );
}
