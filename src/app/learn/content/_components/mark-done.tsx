'use client';

import { Check, CheckCircle2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { setProgressAction } from '@/features/content_library/actions';

/** "Mark as complete" for shared content; becomes a "Completed" note. */
export function MarkDone({
  itemId,
  done,
  label = 'Mark as complete',
}: {
  itemId: string;
  done: boolean;
  label?: string;
}) {
  const router = useRouter();
  const [isDone, setDone] = useState(done);
  const action = useAction(setProgressAction, {
    onSuccess: () => {
      setDone(true);
      toast.success('Marked as done');
      router.refresh();
    },
    onError: (e) => toast.error("Couldn't mark it as done", { description: e.message }),
  });
  if (isDone) {
    return (
      <Alert tone="success" icon={<CheckCircle2 aria-hidden />}>
        Completed. You can come back to it any time to revise.
      </Alert>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 max-sm:[&>button]:w-full">
      <Button
        variant="primary"
        iconLeft={<Check aria-hidden />}
        loading={action.isPending}
        loadingText="Saving…"
        onClick={() => void action.execute({ itemId, status: 'done' })}
      >
        {label}
      </Button>
      <span className="text-small text-ink-3">Your teacher sees when you finish it.</span>
    </div>
  );
}
