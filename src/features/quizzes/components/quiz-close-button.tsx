'use client';

import { Lock, LockOpen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { closeQuizAction, reopenQuizAction } from '../actions';

/** "Close quiz" (asks first; submits open attempts) or "Reopen quiz". */
export function QuizCloseButton({
  itemId,
  title,
  closed,
}: {
  itemId: string;
  title: string;
  closed: boolean;
}) {
  const router = useRouter();
  if (closed) {
    return (
      <Button
        iconLeft={<LockOpen />}
        onClick={async () => {
          const res = await reopenQuizAction({ itemId });
          if (!res.ok) {
            toast.error("Couldn't reopen the quiz", { description: res.error.message });
            return;
          }
          toast.success('Quiz reopened');
          router.refresh();
        }}
      >
        Reopen quiz
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={<Button iconLeft={<Lock />}>Close quiz</Button>}
      title={`Close “${title}”?`}
      description="Students can't start it any more. Anyone taking it now is submitted with the answers they have. You can reopen it later."
      confirmLabel="Close quiz"
      onConfirm={async () => {
        const res = await closeQuizAction({ itemId });
        if (!res.ok) throw new Error(res.error.message);
        toast.success(
          res.data.submitted
            ? `Quiz closed · ${res.data.submitted} attempt${res.data.submitted === 1 ? '' : 's'} submitted`
            : 'Quiz closed',
        );
        router.refresh();
      }}
    />
  );
}
