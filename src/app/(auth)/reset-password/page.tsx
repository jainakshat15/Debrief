import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { Alert, Button, Link, SkeletonText } from '@/components/ui';
import { ResetPasswordForm } from '@/features/_platform/components/auth/password-forms';

export const metadata: Metadata = { title: 'Choose a new password' };

export default function ResetPasswordPage({ searchParams }: PageProps<'/reset-password'>) {
  return (
    <AuthLayout title="Choose a new password" description="You’ll use it the next time you sign in.">
      <Suspense fallback={<SkeletonText lines={4} />}>
        <ResetContent searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function ResetContent({ searchParams }: Pick<PageProps<'/reset-password'>, 'searchParams'>) {
  const sp = await searchParams;
  const token = typeof sp.token === 'string' ? sp.token : null;
  if (!token || sp.error) {
    return (
      <div className="grid gap-4">
        <Alert tone="warning" title="This link doesn’t work any more">
          Reset links expire after an hour and work once. Ask for a new one.
        </Alert>
        <Button asChild variant="primary" fullWidth>
          <Link href="/forgot-password" variant="plain">
            Send a new link
          </Link>
        </Button>
      </div>
    );
  }
  return <ResetPasswordForm token={token} />;
}
