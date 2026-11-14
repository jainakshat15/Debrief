import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { OnboardingPage } from '@/features/_platform/components/onboarding/onboarding-page';

export const metadata: Metadata = { title: 'Set up Debrief' };

export default function TeacherOnboardingPage({ searchParams }: PageProps<'/teach/onboarding'>) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1080px] px-(--gutter) py-8">
          <SkeletonPage />
        </div>
      }
    >
      <OnboardingPage searchParams={searchParams} />
    </Suspense>
  );
}
