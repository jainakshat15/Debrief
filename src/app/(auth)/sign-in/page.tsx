import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { Link } from '@/components/ui';
import { AuthSkeleton } from '@/features/_platform/components/auth/auth-skeleton';
import { GoogleSignIn } from '@/features/_platform/components/auth/google-sign-in';
import { safeNext } from '@/features/_platform/components/auth/safe-next';
import { SignInForm } from '@/features/_platform/components/auth/sign-in-form';
import { getOptionalViewer } from '@/lib/context';

export const metadata: Metadata = { title: 'Sign in' };

export default function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <SignIn searchParams={searchParams} />
    </Suspense>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<'/sign-in'>, 'searchParams'>) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === 'string' ? sp.next : null);
  const viewer = await getOptionalViewer();
  if (viewer) redirect(next ?? '/continue');
  return (
    <AuthLayout
      title="Sign in"
      description="Welcome back to Debrief."
      footer={
        <>
          New here? <Link href="/sign-up">Create an account</Link>
        </>
      }
    >
      <div className="grid gap-4">
        <GoogleSignIn callbackURL={next ?? '/continue'} />
        <SignInForm next={next} />
      </div>
    </AuthLayout>
  );
}
