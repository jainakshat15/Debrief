import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentMarksPage } from '@/features/assignments/components/student/marks-page';
import { StudentMarksSkeleton } from '@/features/assignments/components/student/skeletons';

export const metadata: Metadata = { title: 'My marks' };

export default function LearnMarksPage() {
  return (
    <Suspense fallback={<StudentMarksSkeleton />}>
      <StudentMarksPage />
    </Suspense>
  );
}
