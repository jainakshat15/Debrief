import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentAssignmentDetail } from '@/features/assignments/components/student/assignment-detail';
import { StudentDetailSkeleton } from '@/features/assignments/components/student/skeletons';

export const metadata: Metadata = { title: 'Assignment' };

export default function LearnAssignmentPage({ params }: PageProps<'/learn/assignments/[id]'>) {
  return (
    <Suspense fallback={<StudentDetailSkeleton />}>
      <StudentAssignmentDetail params={params} />
    </Suspense>
  );
}
