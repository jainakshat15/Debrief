import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { InstituteTeachersPage } from '@/features/_platform/components/institute/institute-pages';

export const metadata: Metadata = { title: 'Teachers' };

export default function Page({ params }: PageProps<'/institute/[orgSlug]/teachers'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/institute/[orgSlug]/teachers'>, 'params'>) {
  const { orgSlug } = await params;
  return <InstituteTeachersPage slug={orgSlug} />;
}
