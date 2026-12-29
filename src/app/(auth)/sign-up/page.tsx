import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { Link, SkeletonText } from '@/components/ui';
import { GoogleSignIn } from '@/features/_platform/components/auth/google-sign-in';
import { SignUpForm } from '@/features/_platform/components/auth/sign-up-form';
import { lookupInvite } from '@/features/_platform/server/invites';
import { normaliseInviteInput } from '@/features/_platform/server/tokens';
import { getOptionalViewer } from '@/lib/context';

export const metadata: Metadata = { title: 'Create your account' };

export default function SignUpPage({ searchParams }: PageProps<'/sign-up'>) {
  return (
    <AuthLayout
      title="Create your account"
      description="Teachers set up their classes in about five minutes. Students join with their teacher’s link."
      size="md"
      footer={
        <>
          Already have an account? <Link href="/sign-in">Sign in</Link> · <Link href="/privacy">Privacy</Link>
        </>
      }
    >
      <Suspense fallback={<SkeletonText lines={6} />}>
        <SignUpContent searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function SignUpContent({ searchParams }: Pick<PageProps<'/sign-up'>, 'searchParams'>) {
  // Request-time only (the session, the invite's expiry against the clock): never part of a prerendered shell.
  await connection();
  const sp = await searchParams;
  const invite = typeof sp.invite === 'string' ? normaliseInviteInput(sp.invite) : null;
  const viewer = await getOptionalViewer();
  if (viewer) redirect(invite ? `/invite/${invite}` : '/continue');
  const details = invite ? await lookupInvite(invite) : null;
  const validInvite = details?.status === 'valid' ? invite : null;
  const role: 'teacher' | 'student' =
    details?.status === 'valid'
      ? details.kind === 'batch'
        ? 'student'
        : 'teacher'
      : sp.role === 'student'
        ? 'student'
        : 'teacher';
  const callbackURL = validInvite
    ? `/invite/${validInvite}`
    : role === 'teacher'
      ? '/teach/onboarding'
      : '/learn/join';
  return (
    <div className="grid gap-4">
      <GoogleSignIn callbackURL={callbackURL} />
      <SignUpForm
        invite={validInvite}
        defaultRole={role}
        defaultEmail={details?.status === 'valid' ? (details.email ?? '') : ''}
        lockRole={Boolean(validInvite)}
      />
    </div>
  );
}
