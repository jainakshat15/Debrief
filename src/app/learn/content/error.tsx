'use client';

import { ErrorState, Page } from '@/components/ui';

export default function ContentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Page>
      <ErrorState
        title="We couldn't load your content"
        description="Check your connection and try again."
        onRetry={reset}
        code={error.digest}
      />
    </Page>
  );
}
