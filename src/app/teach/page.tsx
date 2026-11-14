import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DashboardSkeleton } from '@/features/dashboard/components/dashboard-skeleton';
import { TeacherHome } from '@/features/dashboard/components/home';

export const metadata: Metadata = { title: 'Dashboard' };

export default function TeachHomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <TeacherHome />
    </Suspense>
  );
}
