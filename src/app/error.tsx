'use client';

import { useEffect, useTransition } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, ErrorState, FeatureOffState } from '@/components/ui';

/**
 * Error boundary for every route. In production server error messages are hidden, so the copy stays generic and
 * shows the digest as a reference for support.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  useEffect(() => {
    // Surfaces in the browser console for support; server errors are logged with the same digest on the server.
    console.error(error);
  }, [error]);

  if (/FEATURE_DISABLED|isn't turned on/i.test(error.message)) {
    return (
      <FeatureOffState
        titleAs="h1"
        action={
          <Button asChild variant="secondary">
            <NextLink href="/continue">Go to my home</NextLink>
          </Button>
        }
      />
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-lg gap-4 px-4 py-12">
      <h1 className="sr-only">Something went wrong</h1>
      <ErrorState
        title="Something went wrong"
        description="This part of the page didn’t load. Try again; if it keeps happening, tell us the reference below."
        code={error.digest}
        retrying={retrying}
        onRetry={() =>
          startRetry(() => {
            router.refresh();
            reset();
          })
        }
        action={
          <Button asChild variant="ghost">
            <NextLink href="/continue">Go to my home</NextLink>
          </Button>
        }
      />
    </div>
  );
}
