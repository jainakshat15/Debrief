'use client';

import { RotateCcw, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, ProgressBar } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { generationStatusAction, retryGenerationAction } from '../actions';

export interface GenerationProgressProps {
  itemId: string;
  state: 'queued' | 'running' | 'failed';
  progress: number;
  message: string | null;
  error: string | null;
}

/** Shows an AI run's progress (polls every 1.5 s), refreshes the page when done, offers "Try again" on failure. */
export function GenerationProgress({ itemId, ...initial }: GenerationProgressProps) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poll = useAction(generationStatusAction, { silent: true, onError: () => undefined });
  const retry = useAction(retryGenerationAction, {
    onSuccess: () => {
      setStatus({ state: 'queued', progress: 5, message: 'Waiting to start', error: null });
      toast.info('Trying again');
    },
    onError: (e) => toast.error(e.message || 'Couldn’t try again'),
  });

  useEffect(() => {
    if (status.state === 'failed') return;
    let cancelled = false;
    const tick = async () => {
      const res = await poll.execute({ itemId });
      if (cancelled) return;
      if (res.ok) {
        const s = res.data;
        if (s.state === 'done') {
          toast.success('Draft ready. Check it before sharing.');
          router.refresh();
          return;
        }
        if (s.state === 'failed') {
          setStatus({ state: 'failed', progress: 100, message: null, error: s.error });
          return;
        }
        if (s.state) setStatus({ state: s.state, progress: s.progress, message: s.message, error: null });
      }
      timer.current = setTimeout(() => void tick(), 1_500);
    };
    timer.current = setTimeout(() => void tick(), 1_500);
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart polling only when the run restarts
  }, [itemId, status.state === 'failed']);

  if (status.state === 'failed') {
    return (
      <Alert
        tone="danger"
        title="The AI couldn’t finish this"
        action={
          <Button
            size="sm"
            iconLeft={<RotateCcw aria-hidden />}
            loading={retry.isPending}
            onClick={() => void retry.execute({ itemId })}
          >
            Try again
          </Button>
        }
      >
        {status.error ?? 'Something went wrong while writing. Try again.'}
      </Alert>
    );
  }
  return (
    <Card variant="soft" className="grid gap-3" aria-live="polite">
      <div className="flex items-center gap-2 text-small font-semibold text-ink">
        <Sparkles aria-hidden className="size-4 text-accent-ink" />
        The AI is writing this draft
      </div>
      <ProgressBar
        label="Progress"
        value={status.progress}
        showValue
        valueText={status.message ?? (status.state === 'queued' ? 'Waiting to start' : 'Writing')}
      />
      <p className="text-caption text-ink-3">You can leave this page. The draft stays in your library.</p>
    </Card>
  );
}
