import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, SkeletonPage } from '@/components/ui';
import { draftQuestionsAction, regenerateQuestionAction } from '@/features/ai_content/actions';
import { teacherPage } from '@/features/content_library/page-guards';
import { QuizBuilder } from '@/features/quizzes/components/quiz-builder';
import { builderLookups, defaultSettings } from '@/features/quizzes/server/teacher-views';

export const metadata: Metadata = { title: 'New quiz' };

export default function NewQuizPage({ searchParams }: PageProps<'/teach/quizzes/new'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <NewQuiz searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === 'string' && v ? v : null);

async function NewQuiz({ searchParams }: { searchParams: PageProps<'/teach/quizzes/new'>['searchParams'] }) {
  const guard = await teacherPage('/teach/quizzes/new', ['content_library', 'quizzes']);
  if (!guard.ok) return guard.node;
  const { ctx } = guard;
  const sp = await searchParams;
  const { syllabus, classes } = await builderLookups(ctx);
  // Pre-fill from where "New quiz" was pressed (a class, or a subject › chapter › topic in the library).
  const cls = classes.find((c) => c.id === one(sp.classId)) ?? null;
  const topicId = one(sp.topicId);
  const chapterOfTopic = topicId
    ? syllabus.subjects
        .flatMap((s) => s.chapters.map((c) => ({ s, c })))
        .find((x) => x.c.topics.some((t) => t.id === topicId))
    : undefined;
  const chapterId = cls?.chapterId ?? one(sp.chapterId) ?? chapterOfTopic?.c.id ?? null;
  const subjectId =
    cls?.subjectId ??
    one(sp.subjectId) ??
    chapterOfTopic?.s.id ??
    syllabus.subjects.find((s) => s.chapters.some((c) => c.id === chapterId))?.id ??
    null;
  const aiOn = ctx.features.has('ai_content');
  return (
    <Page width="wide">
      <QuizBuilder
        initial={{
          itemId: null,
          title: '',
          instructions: null,
          classId: cls?.id ?? null,
          subjectId,
          chapterId,
          topicIds: topicId ? [topicId] : (cls?.topicIds ?? []),
          status: 'draft',
          settings: defaultSettings(),
          questions: [],
          attemptCount: 0,
        }}
        syllabus={syllabus}
        classes={classes}
        difficultyOn={ctx.features.has('difficulty')}
        aiOn={aiOn}
        draftQuestions={aiOn ? draftQuestionsAction : undefined}
        regenerateQuestion={aiOn ? regenerateQuestionAction : undefined}
        backHref={cls ? `/teach/classes/${cls.id}?tab=content` : '/teach/quizzes'}
      />
    </Page>
  );
}
