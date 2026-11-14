import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { InstituteStudentsPage } from '@/features/_platform/components/institute/institute-pages';

export const metadata: Metadata = { title: 'Students' };

export default function Page({ params }: PageProps<'/institute/[orgSlug]/students'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/institute/[orgSlug]/students'>, 'params'>) {
  const { orgSlug } = await params;
  return <InstituteStudentsPage slug={orgSlug} />;
}
