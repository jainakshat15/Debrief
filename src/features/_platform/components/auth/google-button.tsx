'use client';

import { useState } from 'react';
import { Button, Separator } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { signIn } from '@/lib/auth/client';
import { getDesktopApp } from '@/lib/desktop/bridge';
import { WaitForBrowser } from './app-sign-in';

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4">
      <path
        fill="currentColor"
        d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.4a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.96-4.33 2.96-7.33z"
        opacity=".9"
      />
      <path
        fill="currentColor"
        d="M12 22c2.7 0 4.98-.9 6.64-2.43l-3.24-2.5c-.9.6-2.05.95-3.4.95-2.6 0-4.81-1.76-5.6-4.12H3.06v2.58A10 10 0 0 0 12 22z"
        opacity=".7"
      />
      <path
        fill="currentColor"
        d="M6.4 13.9a6 6 0 0 1 0-3.8V7.52H3.06a10 10 0 0 0 0 8.96L6.4 13.9z"
        opacity=".5"
      />
      <path
        fill="currentColor"
        d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2 10 10 0 0 0 3.06 7.52L6.4 10.1C7.19 7.74 9.4 5.98 12 5.98z"
        opacity=".8"
      />
    </svg>
  );
}

/** "Continue with Google". Rendered only when Google sign-in is configured. */
export function GoogleButton({ callbackURL }: { callbackURL: string }) {
  const [pending, setPending] = useState(false);
  const [inBrowser, setInBrowser] = useState(false);
  return (
    <div className="grid gap-4">
      <Button
        variant="secondary"
        fullWidth
        loading={pending}
        iconLeft={<GoogleMark />}
        onClick={async () => {
          // Google doesn't allow its sign-in page inside an app.
          if (getDesktopApp()) return setInBrowser(true);
          setPending(true);
          const { error } = await signIn.social({ provider: 'google', callbackURL });
          if (error) {
            setPending(false);
            toast.error('Couldn’t reach Google. Try again or use your email.');
          }
        }}
      >
        Continue with Google
      </Button>
      <Separator label="or" />
      {inBrowser && <WaitForBrowser next={callbackURL} onClose={() => setInBrowser(false)} />}
    </div>
  );
}
