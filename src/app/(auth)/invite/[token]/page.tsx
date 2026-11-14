import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { SkeletonText } from '@/components/ui';
import { InviteContent } from '@/features/_platform/components/auth/invite-content';

export const metadata: Metadata = { title: 'Your invite' };

export default function InvitePage({ params }: PageProps<'/invite/[token]'>) {
  return (
    <Suspense
      fallback={
        <AuthLayout title="Opening your invite">
          <SkeletonText lines={4} />
        </AuthLayout>
      }
    >
      <InviteContent params={params} />
    </Suspense>
  );
}
