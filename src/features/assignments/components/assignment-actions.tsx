'use client';

import { BellRing, Lock, LockOpen, MoreHorizontal, Pencil, Send, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Link,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import {
  deleteAssignmentAction,
  remindStudentsAction,
  setAssignmentOpenAction,
  shareAssignmentAction,
} from '../actions';
import { plural } from './format';

/** Header actions on the tracking page: share a draft, edit, close/reopen, delete. */
export function AssignmentActions({
  id,
  status,
  assigned,
}: {
  id: string;
  status: 'draft' | 'published' | 'closed';
  assigned: number;
}) {
  const router = useRouter();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const share = useAction(shareAssignmentAction, {
    onSuccess: () => {
      toast.success(`Assignment sent to ${plural(assigned, 'student')}`);
      router.refresh();
    },
  });
  const setOpen = useAction(setAssignmentOpenAction, {
    onSuccess: (d) => {
      toast.success(d.open ? 'Assignment reopened. Students can hand in again.' : 'Assignment closed. Students can’t hand in any more.');
      router.refresh();
    },
  });

  return (
    <>
      {status === 'draft' && (
        <Button
          variant="primary"
          iconLeft={<Send aria-hidden />}
          loading={share.isPending}
          onClick={() => void share.execute({ assignmentId: id })}
        >
          Send to students
        </Button>
      )}
      <Button asChild variant="secondary" iconLeft={<Pencil aria-hidden />}>
        <Link href={`/teach/assignments/${id}/edit`} variant="plain">
          Edit
        </Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label="More actions" icon={<MoreHorizontal />} variant="secondary" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {status === 'published' && (
            <DropdownMenuItem icon={<Lock />} onSelect={() => void setOpen.execute({ assignmentId: id, open: false })}>
              Close to new work
            </DropdownMenuItem>
          )}
          {status === 'closed' && (
            <DropdownMenuItem icon={<LockOpen />} onSelect={() => void setOpen.execute({ assignmentId: id, open: true })}>
              Reopen
            </DropdownMenuItem>
          )}
          {status !== 'draft' && <DropdownMenuSeparator />}
          <DropdownMenuItem tone="danger" icon={<Trash2 />} onSelect={() => setDeleteOpen(true)}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        tone="danger"
        title="Delete this assignment?"
        description="Students lose access and their submissions are removed. This can’t be undone."
        confirmLabel="Delete"
        onConfirm={async () => {
          const res = await deleteAssignmentAction({ assignmentId: id });
          if (!res.ok) throw new Error(res.error.message);
          toast.success('Assignment deleted');
          router.push('/teach/assignments');
          router.refresh();
        }}
      />
    </>
  );
}

/**
 * "Remind N students": reminds everyone who hasn't handed in (or has work returned), or only `studentIds` (a row's
 * "Remind", the class grid's "Remind N"). Students already reminded today are skipped by the server.
 */
export function RemindButton({
  id,
  owing,
  size = 'sm',
  studentIds,
  label,
  variant = 'secondary',
  accessibleLabel,
}: {
  id: string;
  owing: number;
  size?: 'sm' | 'md';
  studentIds?: string[];
  label?: string;
  variant?: 'secondary' | 'ghost';
  accessibleLabel?: string;
}) {
  const router = useRouter();
  const remind = useAction(remindStudentsAction, {
    onSuccess: (d) => {
      if (d.reminded > 0) {
        toast.success(
          `Reminder sent to ${plural(d.reminded, 'student')}${
            d.alreadyReminded ? ` (${d.alreadyReminded} already reminded today)` : ''
          }`,
        );
      } else if (d.alreadyReminded) {
        toast.info(
          d.alreadyReminded === 1 && studentIds?.length === 1
            ? 'Already reminded today. You can remind them again tomorrow.'
            : `Already reminded today: ${plural(d.alreadyReminded, 'student')}. Try again tomorrow.`,
        );
      } else {
        toast.info(
          d.owing
            ? 'Nobody could be reminded in the app yet: these students haven’t joined the student portal.'
            : 'Everyone has handed in.',
        );
      }
      router.refresh();
    },
  });
  if (owing === 0) return null;
  return (
    <Button
      size={size}
      variant={variant}
      iconLeft={<BellRing aria-hidden />}
      loading={remind.isPending}
      aria-label={accessibleLabel}
      onClick={() => void remind.execute({ assignmentId: id, studentIds })}
    >
      {label ?? `Remind ${plural(owing, 'student')}`}
    </Button>
  );
}
