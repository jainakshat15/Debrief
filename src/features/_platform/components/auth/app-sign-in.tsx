'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Alert, Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Spinner } from '@/components/ui';
import { tellApp } from '@/lib/desktop/bridge';
import { newLink, shortCode } from '@/lib/desktop/link';

const EVERY_MS = 2000;
const GIVE_UP_MS = 10 * 60_000;

function Code({ value }: { value: string }) {
  return <p className="rounded-md border border-line bg-surface-2 py-3 text-center font-mono text-h1 tracking-widest">{value}</p>;
}

/** Inside the desktop app: waits while the person confirms in their browser, then goes on signed in. */
export function WaitForBrowser({ next, onClose }: { next: string; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const page = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    let timer = 0;
    const started = Date.now();
    void (async () => {
      const { secret, challenge } = await newLink();
      if (!live) return;
      setCode(shortCode(challenge));
      page.current = `${window.location.origin}/app-sign-in?c=${challenge}`;
      await tellApp('open_external', { url: page.current }).catch((e: Error) => live && setProblem(e.message));
      const ask = async () => {
        if (!live) return;
        const res = await fetch('/api/auth/desktop/claim', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ secret }),
        }).catch(() => null);
        const answer = res?.ok ? ((await res.json().catch(() => null)) as { signedIn?: boolean } | null) : null;
        if (!live) return;
        if (answer?.signedIn) return window.location.replace(next);
        if (Date.now() - started > GIVE_UP_MS) return setProblem('That took too long. Close this and try again.');
        timer = window.setTimeout(() => void ask(), EVERY_MS);
      };
      await ask();
    })();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [next]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Finish in your browser</DialogTitle>
          <DialogDescription>
            We opened Debrief in your browser. Sign in there, check that it shows this code, then press Continue.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          {code ? <Code value={code} /> : <Spinner label="Getting a code" />}
          {problem && <Alert tone="warning">{problem}</Alert>}
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            iconLeft={<ExternalLink aria-hidden />}
            onClick={() => page.current && void tellApp('open_external', { url: page.current }).catch((e: Error) => setProblem(e.message))}
          >
            Open the browser again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** In the browser: "Sign in to the Debrief app as …?" */
export function ApproveApp({ challenge, email }: { challenge: string; email: string }) {
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'failed'>('ask');
  if (state === 'done')
    return (
      <Alert tone="success" title="You’re signed in">
        Go back to the Debrief app. You can close this page.
      </Alert>
    );
  return (
    <div className="grid gap-4">
      <Code value={shortCode(challenge)} />
      <p className="text-small text-ink-2">
        The app will be signed in as <strong className="text-ink">{email}</strong>. Continue only if you just pressed
        “Continue with Google” in the Debrief app on this computer and it shows the same code.
      </p>
      {state === 'failed' && <Alert tone="danger">That didn’t work. Check your internet and try again.</Alert>}
      <Button
        variant="primary"
        fullWidth
        loading={state === 'busy'}
        onClick={async () => {
          setState('busy');
          const res = await fetch('/api/auth/desktop/approve', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ challenge }),
          }).catch(() => null);
          setState(res?.ok ? 'done' : 'failed');
        }}
      >
        Continue
      </Button>
    </div>
  );
}
