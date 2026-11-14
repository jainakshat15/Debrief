import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { InstituteSettingsPage } from '@/features/_platform/components/institute/institute-pages';

export const metadata: Metadata = { title: 'Settings' };

export default function Page({ params }: PageProps<'/institute/[orgSlug]/settings'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/institute/[orgSlug]/settings'>, 'params'>) {
  const { orgSlug } = await params;
  return <InstituteSettingsPage slug={orgSlug} />;
}
