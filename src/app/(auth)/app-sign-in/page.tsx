import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { Alert, Link, SkeletonText } from '@/components/ui';
import { ApproveApp } from '@/features/_platform/components/auth/app-sign-in';
import { getOptionalViewer } from '@/lib/context';
import { signInUrlFor } from '@/lib/request-path';

export const metadata: Metadata = { title: 'Sign in to the app', robots: { index: false }, referrer: 'no-referrer' };

/** The desktop app opens this page in the browser to get signed in. */
export default function AppSignInPage({ searchParams }: PageProps<'/app-sign-in'>) {
  return (
    <AuthLayout title="Sign in to the Debrief app" description="Check that the app shows the same code.">
      <Suspense fallback={<SkeletonText lines={4} />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function Content({ searchParams }: Pick<PageProps<'/app-sign-in'>, 'searchParams'>) {
  const { c } = await searchParams;
  if (typeof c !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(c))
    return <Alert tone="warning">This link isn’t complete. Press “Continue with Google” in the app again.</Alert>;
  const viewer = await getOptionalViewer();
  if (!viewer) redirect(signInUrlFor('/app-sign-in', `?c=${c}`));
  return (
    <div className="grid gap-4">
      <ApproveApp challenge={c} email={viewer.email} />
      <p className="text-center text-small text-ink-3">
        Not you? <Link href="/sign-out">Sign out</Link> and try again.
      </p>
    </div>
  );
}
