import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthLayout } from '@/components/shell';
import { Alert, Link, SkeletonText } from '@/components/ui';
import { ResendVerification } from '@/features/_platform/components/auth/password-forms';
import { zEmail } from '@/lib/validation';

export const metadata: Metadata = { title: 'Confirm your email' };

export default function VerifyEmailPage({ searchParams }: PageProps<'/verify-email'>) {
  return (
    <AuthLayout
      title="Confirm your email"
      description="We sent you a link. Open it on this device to finish signing in."
      footer={
        <>
          Wrong address? <Link href="/sign-up">Create the account again</Link>
        </>
      }
    >
      <Suspense fallback={<SkeletonText lines={3} />}>
        <VerifyContent searchParams={searchParams} />
      </Suspense>
    </AuthLayout>
  );
}

async function VerifyContent({ searchParams }: Pick<PageProps<'/verify-email'>, 'searchParams'>) {
  const sp = await searchParams;
  const email = zEmail.safeParse(sp.email);
  return (
    <div className="grid gap-4">
      {sp.error ? (
        <Alert tone="warning" title="That link didn’t work">
          It may have expired (links last an hour) or been used already. Send a new one below.
        </Alert>
      ) : (
        <p className="text-ink-2">
          {email.success ? (
            <>
              Check the inbox for <strong className="text-ink">{email.data}</strong>. The email can take a minute; look
              in spam too.
            </>
          ) : (
            'Check your inbox for the confirmation email. It can take a minute; look in spam too.'
          )}
        </p>
      )}
      {email.success ? (
        <ResendVerification email={email.data} />
      ) : (
        <Link href="/sign-in">Sign in to get a new link</Link>
      )}
    </div>
  );
}
