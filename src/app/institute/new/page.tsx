import { connection } from 'next/server';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { AuthLayout } from '@/components/shell';
import { Link, SkeletonText } from '@/components/ui';
import { CreateInstituteForm } from '@/features/_platform/components/institute/create-institute-form';
import { getOptionalViewer } from '@/lib/context';

export const metadata: Metadata = { title: 'Create an institute' };

export default function NewInstitutePage() {
  return (
    <AuthLayout
      title="Create an institute"
      description="Bring your teachers together: shared branding, one place to invite teachers and decide which features they use."
      size="md"
      footer={<Link href="/continue">Back to Debrief</Link>}
    >
      <Suspense fallback={<SkeletonText lines={5} />}>
        <Gate />
      </Suspense>
    </AuthLayout>
  );
}

async function Gate() {
  // Request-time only: never prerender a session read.
  await connection();
  const viewer = await getOptionalViewer();
  if (!viewer) redirect('/sign-in?next=%2Finstitute%2Fnew');
  return <CreateInstituteForm />;
}
