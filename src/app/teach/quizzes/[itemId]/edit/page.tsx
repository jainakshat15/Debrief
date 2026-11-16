import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, SkeletonPage } from '@/components/ui';
import { draftQuestionsAction, regenerateQuestionAction } from '@/features/ai_content/actions';
import { loadOr, teacherPage } from '@/features/content_library/page-guards';
import { QuizBuilder } from '@/features/quizzes/components/quiz-builder';
import { getQuizForEdit } from '@/features/quizzes/server/builder';
import { builderLookups } from '@/features/quizzes/server/teacher-views';

export const metadata: Metadata = { title: 'Edit quiz' };

export default function EditQuizPage({ params, searchParams }: PageProps<'/teach/quizzes/[itemId]/edit'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <EditQuiz params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditQuiz({
  params,
  searchParams,
}: {
  params: PageProps<'/teach/quizzes/[itemId]/edit'>['params'];
  searchParams: PageProps<'/teach/quizzes/[itemId]/edit'>['searchParams'];
}) {
  const { itemId } = await params;
  const initialPreview = (await searchParams).preview === '1';
  const guard = await teacherPage(`/teach/quizzes/${itemId}/edit`, ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const loaded = await loadOr(() => getQuizForEdit(ctx, itemId), 'teacher');
  if (!loaded.ok) return loaded.node;
  const quiz = loaded.data;
  const { syllabus, classes } = await builderLookups(ctx);
  const aiOn = ctx.features.has('ai_content');
  return (
    <Page width="wide">
      <QuizBuilder
        initial={{
          itemId: quiz.itemId,
          title: quiz.title,
          instructions: quiz.instructions,
          classId: quiz.classId,
          subjectId: quiz.subjectId,
          chapterId: quiz.chapterId,
          topicIds: quiz.topicIds,
          status: quiz.status,
          settings: quiz.settings,
          questions: quiz.questions,
          attemptCount: quiz.attemptCount,
        }}
        syllabus={syllabus}
        classes={classes}
        difficultyOn={ctx.features.has('difficulty')}
        aiOn={aiOn}
        draftQuestions={aiOn ? draftQuestionsAction : undefined}
        regenerateQuestion={aiOn ? regenerateQuestionAction : undefined}
        backHref={`/teach/quizzes/${quiz.itemId}`}
        initialPreview={initialPreview}
      />
    </Page>
  );
}
