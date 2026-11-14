'use client';

import { ErrorState, Page } from '@/components/ui';

export default function TeacherQuizzesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Page>
      <ErrorState
        title="We couldn't load your quizzes"
        description="Nothing you saved is lost. Check your connection and try again."
        onRetry={reset}
        code={error.digest}
      />
    </Page>
  );
}
