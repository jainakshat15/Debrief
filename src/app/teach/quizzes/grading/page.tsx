import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonPage } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import { teacherPage } from '@/features/content_library/page-guards';
import { listUngradedQuizAnswers } from '@/features/quizzes';
import { GradingQueue, type GradingItem } from '@/features/quizzes/components/grading-queue';

export const metadata: Metadata = { title: 'Quiz answers to grade' };

export default function QuizGradingPage({ searchParams }: PageProps<'/teach/quizzes/grading'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <QuizGrading searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === 'string' && v ? v : null);

async function QuizGrading({
  searchParams,
}: {
  searchParams: PageProps<'/teach/quizzes/grading'>['searchParams'];
}) {
  const guard = await teacherPage('/teach/quizzes/grading', ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const sp = await searchParams;
  const attempt = one(sp.attempt);
  const quiz = one(sp.quiz);
  const all = await listUngradedQuizAnswers(ctx, quiz ? { itemId: quiz } : {});
  // The highlighted attempt's answers come first.
  const sorted = attempt
    ? [...all.filter((a) => a.attemptId === attempt), ...all.filter((a) => a.attemptId !== attempt)]
    : all;
  const items: GradingItem[] = sorted.map((a) => ({
    attemptId: a.attemptId,
    itemId: a.itemId,
    quizTitle: a.quizTitle,
    questionId: a.questionId,
    questionNo: a.questionNo,
    prompt: a.prompt,
    modelAnswer: a.modelAnswer,
    answerText: a.answerText,
    marks: a.marks,
    studentName: a.studentName,
    submittedAt: a.submittedAt?.toISOString() ?? null,
    submittedLabel: a.submittedAt ? formatDateTime(a.submittedAt, { timeZone: ctx.timeZone }) : null,
  }));
  return (
    <Page width="narrow">
      <PageHeader
        backHref={quiz ? `/teach/quizzes/${quiz}` : '/teach/quizzes'}
        backLabel={quiz ? 'Quiz results' : 'Quizzes'}
        title="Quiz answers to grade"
        description={
          items.length
            ? `${items.length} long answer${items.length === 1 ? '' : 's'} waiting for your marks. Scores show to students once you've marked them.`
            : undefined
        }
        info="Long-answer questions aren't marked automatically. Give marks out of the question's total and, if you like, a short comment."
      />
      <GradingQueue items={items} highlightAttempt={attempt} />
    </Page>
  );
}
