'use client';

import { MessageSquareWarning } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { requestRegradeAction } from '../../actions';

/** "Ask for a regrade": the student explains what they'd like the teacher to look at again. */
export function RegradeDialog({ assignmentId }: { assignmentId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const action = useAction(requestRegradeAction, { silent: true });

  const send = async () => {
    const res = await action.execute({ assignmentId, reason });
    if (!res.ok) {
      setError(res.error.fieldErrors?.reason?.[0] ?? res.error.message);
      return;
    }
    toast.success('Regrade request sent');
    setOpen(false);
    setReason('');
    setError(undefined);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" iconLeft={<MessageSquareWarning aria-hidden />}>
          Ask for a regrade
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Ask for a regrade</DialogTitle>
          <DialogDescription>Tell your teacher what you’d like them to look at again. They’ll see your note with your work.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="What should your teacher look at?" required error={error}>
            <Textarea
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(undefined);
              }}
              placeholder="e.g. I think question 3 was marked wrong — my answer matches the worked example."
              minRows={4}
              maxLength={2000}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" loading={action.isPending} onClick={() => void send()}>
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
