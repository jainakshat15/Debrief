'use client';

import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { leaveBatchAction } from '../actions';

export function LeaveBatchButton({ batchId, name }: { batchId: string; name: string }) {
  const router = useRouter();
  const leave = useAction(leaveBatchAction, { silent: true });
  return (
    <ConfirmDialog
      trigger={
        <Button size="sm" variant="ghost" iconLeft={<LogOut aria-hidden />}>
          Leave
        </Button>
      }
      tone="danger"
      title={`Leave ${name}?`}
      description="You stop getting its classes, work and messages. Your teacher keeps your past work and can add you back."
      confirmLabel={`Leave ${name}`}
      onConfirm={async () => {
        const r = await leave.execute({ batchId });
        if (!r.ok) throw new Error(r.error.message);
        toast.success(`You left ${r.data.name}`);
        router.refresh();
      }}
    />
  );
}
