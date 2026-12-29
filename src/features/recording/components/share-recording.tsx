'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { shareRecordingAction } from '../actions';

/** Share a recording that has no summary to go with it, or stop sharing it. */
export function ShareRecording({ classId, shared }: { classId: string; shared: boolean }) {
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
        <Button
          size="sm"
          variant={shared ? 'secondary' : 'primary'}
          iconLeft={shared ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          loading={share.isPending}
          onClick={() => void share.execute({ classId, shared: !shared })}
        >
          {shared ? 'Stop sharing' : 'Share with students'}
        </Button>
      }
    >
      {shared ? 'Everyone in this class’s batches can open it.' : 'Share it when you have checked it.'}
    </Alert>
  );
}
