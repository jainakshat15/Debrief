'use client';

import { Play, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { startAttemptAction } from '@/features/quizzes/actions';

/** Starts (or resumes) an attempt and opens the taking screen. */
export function StartQuizButton({
  itemId,
  label = 'Start quiz',
  variant = 'primary',
  retry = false,
}: {
  itemId: string;
  label?: string;
  variant?: 'primary' | 'secondary';
  retry?: boolean;
}) {
  const router = useRouter();
  const start = useAction(startAttemptAction, {
    onSuccess: (data) => router.push(`/learn/quizzes/${itemId}/take/${data.attemptId}`),
    onError: (e) => {
      toast.error("Couldn't start the quiz", { description: e.message });
      router.refresh();
    },
  });
  return (
    <Button
      variant={variant}
      iconLeft={retry ? <RotateCcw aria-hidden /> : <Play aria-hidden />}
      loading={start.isPending}
      loadingText="Starting…"
      onClick={() => void start.execute({ itemId })}
    >
      {label}
    </Button>
  );
}
