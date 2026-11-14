'use client';

import { ErrorState, Page } from '@/components/ui';

export default function LibraryError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Page>
      <ErrorState
        title="The library couldn’t load"
        description="Something went wrong on our side. Try again in a moment."
        onRetry={reset}
        code={error.digest}
        titleAs="h1"
      />
    </Page>
  );
}
