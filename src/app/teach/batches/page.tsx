import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { BatchesPage } from '@/features/_platform/components/batches/batches-page';

export const metadata: Metadata = { title: 'Batches' };

export default function TeachBatchesPage({ searchParams }: PageProps<'/teach/batches'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ searchParams }: Pick<PageProps<'/teach/batches'>, 'searchParams'>) {
  const sp = await searchParams;
  return <BatchesPage showArchived={sp.archived === '1'} />;
}
