import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { z } from 'zod';
import { SkeletonPage } from '@/components/ui';
import { TeacherQuestionsInbox } from '@/features/class_qa/components/questions-views';
import { withSignIn } from '@/features/recording/ui';

export const metadata: Metadata = { title: 'Questions' };

const query = z.object({
  filter: z.enum(['open', 'answered', 'all']).catch('open').default('open'),
  q: z
    .string()
    .regex(/^cq_[0-9a-z]+$/)
    .optional()
    .catch(undefined),
});

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const parsed = query.parse(await searchParams);
  return withSignIn('/teach/questions', () => TeacherQuestionsInbox({ filter: parsed.filter, focus: parsed.q ?? null }));
}

/** Teacher: questions inbox (feature `class_qa`). */
export default function TeachQuestionsPage(props: PageProps<'/teach/questions'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content searchParams={props.searchParams} />
    </Suspense>
  );
}
