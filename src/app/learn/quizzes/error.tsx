'use client';

import { ErrorState, Page } from '@/components/ui';

export default function QuizzesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Page>
      <ErrorState
        title="We couldn't load this quiz"
        description="Your answers are saved as you go. Check your connection and try again."
        onRetry={reset}
        code={error.digest}
      />
    </Page>
  );
}
