import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { InstituteOverviewPage } from '@/features/_platform/components/institute/overview-page';

export const metadata: Metadata = { title: 'Institute console' };

export default function Page({ params }: PageProps<'/institute/[orgSlug]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/institute/[orgSlug]'>, 'params'>) {
  const { orgSlug } = await params;
  return <InstituteOverviewPage slug={orgSlug} />;
}
