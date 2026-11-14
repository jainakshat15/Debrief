import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { MyAttendancePage } from '@/features/attendance/components/my-attendance-page';
import { withSignIn } from '@/features/recording/ui';

export const metadata: Metadata = { title: 'Attendance' };

async function Content() {
  await connection();
  return withSignIn('/learn/attendance', () => MyAttendancePage());
}

/** Student: own attendance history (feature `attendance`). */
export default function LearnAttendancePage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content />
    </Suspense>
  );
}
