import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentAssignmentList } from '@/features/assignments/components/student/assignment-list';
import { StudentListSkeleton } from '@/features/assignments/components/student/skeletons';

export const metadata: Metadata = { title: 'Assignments' };

export default function LearnAssignmentsPage() {
  return (
    <Suspense fallback={<StudentListSkeleton />}>
      <StudentAssignmentList />
    </Suspense>
  );
}
