import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { SkeletonPage } from '@/components/ui';
import { BatchDetailPage } from '@/features/_platform/components/batches/batch-detail-page';
import { isAppError } from '@/lib/errors';
import { isId } from '@/lib/ids';

export const metadata: Metadata = { title: 'Batch' };

export default function TeachBatchPage({ params }: PageProps<'/teach/batches/[batchId]'>) {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<'/teach/batches/[batchId]'>, 'params'>) {
  const { batchId } = await params;
  if (!isId(batchId, 'bat')) notFound();
  try {
    return await BatchDetailPage({ batchId });
  } catch (error) {
    if (isAppError(error) && error.code === 'NOT_FOUND') notFound();
    throw error;
  }
}
