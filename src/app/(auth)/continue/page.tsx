import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ContinueRedirect } from '@/features/_platform/components/auth/continue-redirect';
import { ShellSkeleton } from '@/features/_platform/components/shell-skeleton';

export const metadata: Metadata = { title: 'Opening Debrief' };

/** After sign-in: sends the person to the right home (teacher, student, admin or onboarding). */
export default function ContinuePage() {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <ContinueRedirect />
    </Suspense>
  );
}
