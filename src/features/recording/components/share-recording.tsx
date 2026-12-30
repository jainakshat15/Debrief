'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Alert, Button, WhatsAppButton } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { shareRecordingAction } from '../actions';

/** Share a recording that has no summary to go with it, or stop sharing it. */
export function ShareRecording({
  classId,
  classTitle,
  shared,
  canLink,
}: {
  classId: string;
  classTitle: string;
  shared: boolean;
  /** Students can open links to Debrief (the student portal is on). */
  canLink: boolean;
}) {
  const router = useRouter();
  const share = useAction(shareRecordingAction, {
    onSuccess: (r) => {
      toast.success(r.shared ? 'Shared with your students' : 'Students can no longer see this recording');
      router.refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Alert
      tone={shared ? 'success' : 'info'}
      title={shared ? 'Students can watch this recording' : 'Only you can see this recording'}
      action={
        <>
          {shared && canLink ? (
            <WhatsAppButton
              size="sm"
              title={classTitle}
              note="The class recording is ready. Sign in to Debrief to watch it."
              path={`/learn/classes/${classId}?tab=recording`}
            />
          ) : null}
          <Button
            size="sm"
            variant={shared ? 'secondary' : 'primary'}
            iconLeft={shared ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
            loading={share.isPending}
            onClick={() => void share.execute({ classId, shared: !shared })}
          >
            {shared ? 'Stop sharing' : 'Share with students'}
          </Button>
        </>
      }
    >
      {shared ? 'Everyone in this class’s batches can open it.' : 'Share it when you have checked it.'}
    </Alert>
  );
}
