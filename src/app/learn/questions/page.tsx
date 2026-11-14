import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { StudentQuestionsPage } from '@/features/class_qa/components/questions-views';
import { withSignIn } from '@/features/recording/ui';

export const metadata: Metadata = { title: 'My questions' };

async function Content() {
  await connection();
  return withSignIn('/learn/questions', () => StudentQuestionsPage());
}

/** Student: own questions across classes (feature `class_qa`). */
export default function LearnQuestionsPage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content />
    </Suspense>
  );
}
