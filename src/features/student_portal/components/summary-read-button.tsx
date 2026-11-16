'use client';

import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { markSummaryReadAction } from '../actions';

/** "Mark as read" on a shared class summary (counts toward "n of m done in this class"). */
export function SummaryReadButton({ classId, read }: { classId: string; read: boolean }) {
  const router = useRouter();
  const action = useAction(markSummaryReadAction, { silent: true });
  if (read)
    return (
      <Badge tone="success" icon={<Check aria-hidden />}>
        Read
      </Badge>
    );
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={action.isPending}
      iconLeft={<Check aria-hidden />}
      onClick={async () => {
        const r = await action.execute({ classId });
        if (!r.ok) {
          toast.error(r.error.message);
          return;
        }
        toast.success('Summary marked as read');
        router.refresh();
      }}
    >
      Mark as read
    </Button>
  );
}
