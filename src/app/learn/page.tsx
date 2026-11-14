import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentHomePage, StudentHomeSkeleton } from '@/features/student_portal/components/home-page';

export const metadata: Metadata = { title: 'Home' };

export default function StudentHomeRoute() {
  return (
    <Suspense fallback={<StudentHomeSkeleton />}>
      <StudentHomePage />
    </Suspense>
  );
}
