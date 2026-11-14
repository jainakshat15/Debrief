import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { InstituteFeaturesPage } from '@/features/_platform/components/institute/institute-pages';

export const metadata: Metadata = { title: 'Features' };

export default function Page({ params }: PageProps<'/institute/[orgSlug]/features'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/institute/[orgSlug]/features'>, 'params'>) {
  const { orgSlug } = await params;
  return <InstituteFeaturesPage slug={orgSlug} />;
}
