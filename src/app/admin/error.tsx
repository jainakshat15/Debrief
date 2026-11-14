'use client';

import { Page } from '@/components/ui/page';
import { ErrorState } from '@/components/ui/error-state';

/** Error boundary for every admin page. Shows the error digest so support can find the log line. */
export default function AdminError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <Page>
      <ErrorState
        title="This admin page couldn’t load"
        description="Something went wrong on our side. Try again; if it keeps happening, check the logs for this code."
        code={error.digest}
        onRetry={() => retry()}
      />
    </Page>
  );
}
