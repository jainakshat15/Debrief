import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Page, PageHeader, SkeletonCard } from '@/components/ui';
import { StudentSettings } from '@/features/_platform/components/student/student-settings';

export const metadata: Metadata = { title: 'Settings' };

export default function LearnSettingsPage() {
  return (
    <Page>
      <PageHeader title="Settings" description="Your account and how Debrief looks." />
      <Suspense fallback={<SkeletonCard />}>
        <StudentSettings />
      </Suspense>
    </Page>
  );
}
