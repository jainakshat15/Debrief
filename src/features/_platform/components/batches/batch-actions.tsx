'use client';

import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, Pencil } from 'lucide-react';
import { Button, ConfirmDialog } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { archiveBatchAction } from '../../actions/batches';
import { BatchFormDialog, type BatchFormValues } from './batch-form-dialog';

export function BatchActions({
  batchId,
  values,
  archived,
}: {
  batchId: string;
  values: BatchFormValues;
  archived: boolean;
}) {
  const router = useRouter();
  const archive = useAction(archiveBatchAction, { silent: true });
  return (
    <>
      <BatchFormDialog
        batchId={batchId}
        initial={values}
        trigger={
          <Button iconLeft={<Pencil />} disabled={archived}>
            Edit batch
          </Button>
        }
      />
      <ConfirmDialog
        trigger={
          <Button
            variant={archived ? 'secondary' : 'danger-ghost'}
            iconLeft={archived ? <ArchiveRestore /> : <Archive />}
          >
            {archived ? 'Restore batch' : 'Archive batch'}
          </Button>
        }
        tone={archived ? 'default' : 'danger'}
        title={archived ? `Restore ${values.name}?` : `Archive ${values.name}?`}
        description={
          archived
            ? 'Students see the batch again and you can schedule and share with it.'
            : 'Students stop seeing it and its invite link stops working. Classes, work and marks are kept; you can restore it later.'
        }
        confirmLabel={archived ? 'Restore batch' : `Archive ${values.name}`}
        onConfirm={async () => {
          const res = await archive.execute({ batchId, archived: !archived });
          if (!res.ok) throw new Error(res.error.message);
          toast.success(archived ? 'Batch restored' : 'Batch archived');
          router.refresh();
        }}
      />
    </>
  );
}
