'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Spinner } from '@/components/ui';
import { signOut } from '@/lib/auth/client';

/** Ends the session, then goes to the sign-in page. */
export function SignOutNow() {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void signOut().then(({ error }) => {
      if (cancelled) return;
      if (error && error.status !== 401) {
        setFailed(true);
        return;
      }
      router.replace('/sign-in');
      router.refresh();
    });
    return () => {
      cancelled = true;
    };
  }, [router]);
  if (failed) {
    return (
      <div className="grid gap-3">
        <Alert tone="danger" title="Couldn’t sign you out">
          Check your connection and try again.
        </Alert>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="flex justify-center py-4" role="status">
      <Spinner label="Signing out" />
    </div>
  );
}
