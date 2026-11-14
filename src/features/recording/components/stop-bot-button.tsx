'use client';

import { Square } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { stopBotAction } from '../actions';

/** Asks the bot to leave the meeting; the recording is processed straight away. */
export function StopBotButton({ classId }: { classId: string }) {
  const router = useRouter();
  return (
    <div>
      <ConfirmDialog
        trigger={
          <Button variant="secondary" iconLeft={<Square />}>
            Stop recording
          </Button>
        }
        title="Stop recording now?"
        description="The bot leaves the meeting and Debrief starts processing what it recorded so far."
        confirmLabel="Stop recording"
        onConfirm={async () => {
          const res = await stopBotAction({ classId });
          if (!res.ok) throw new Error(res.error.message);
          toast.success('The bot is leaving. Processing starts in a moment.');
          router.refresh();
        }}
      />
    </div>
  );
}
