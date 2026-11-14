import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { TeacherSettingsPage } from '@/features/_platform/components/settings/teacher-settings-page';

export const metadata: Metadata = { title: 'Settings' };

export default function TeachSettingsPage({ searchParams }: PageProps<'/teach/settings'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: Pick<PageProps<'/teach/settings'>, 'searchParams'>) {
  const sp = await searchParams;
  return <TeacherSettingsPage section={typeof sp.section === 'string' ? sp.section : null} />;
}
