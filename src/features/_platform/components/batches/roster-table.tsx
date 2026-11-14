'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MailPlus, Trash2, UserMinus, Users } from 'lucide-react';
import {
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
  List,
  ListItem,
  SearchInput,
  StatusBadge,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { removeStudentAction, resendInviteAction, revokeInviteAction } from '../../actions/batches';

export interface RosterRow {
  studentId: string;
  name: string;
  email: string;
  status: 'joined' | 'invited' | 'added';
  addedOn: string;
}

const STATUS_MAP = {
  joined: { label: 'Joined', tone: 'success' as const },
  invited: { label: 'Invited', tone: 'info' as const },
  added: { label: 'No account yet', tone: 'neutral' as const },
};

export function RosterTable({
  batchId,
  batchName,
  rows,
}: {
  batchId: string;
  batchName: string;
  rows: RosterRow[];
}) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [removing, setRemoving] = useState<RosterRow | null>(null);
  const remove = useAction(removeStudentAction, { silent: true });
  const shown = rows.filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Card data-testid="roster">
      <CardHeader
        title="Students"
        description={`${rows.length} in ${batchName}`}
        info="Joined: they signed in and see this batch. Invited: we emailed them a link. No account yet: they get class emails until they join."
        actions={
          rows.length > 5 ? (
            <SearchInput
              value={q}
              onValueChange={setQ}
              placeholder="Search students"
              className="w-56 max-sm:w-full"
            />
          ) : undefined
        }
      />
      <CardBody className="pt-0">
        <DataTable
          data={shown}
          getRowId={(r) => r.studentId}
          getRowLabel={(r) => r.name}
          caption={`Students in ${batchName}`}
          captionHidden
          columns={[
            {
              id: 'name',
              header: 'Student',
              sortValue: (r) => r.name.toLowerCase(),
              cell: (r) => (
                <span className="flex items-center gap-2.5">
                  <Avatar name={r.name} size="sm" decorative />
                  <span className="grid min-w-0">
                    <span className="truncate font-semibold text-ink">{r.name}</span>
                    <span className="truncate text-caption text-ink-3">{r.email}</span>
                  </span>
                </span>
              ),
            },
            {
              id: 'status',
              header: 'Student portal',
              sortValue: (r) => r.status,
              cell: (r) => <StatusBadge status={r.status} map={STATUS_MAP} />,
            },
            {
              id: 'added',
              header: 'Added',
              sortValue: (r) => r.addedOn,
              cell: (r) => r.addedOn,
              hideOnMobile: true,
            },
          ]}
          rowActions={(r) => [
            {
              label: `Remove from ${batchName}`,
              icon: <UserMinus />,
              tone: 'danger',
              onSelect: () => setRemoving(r),
            },
          ]}
          emptyState={
            <EmptyState
              size="compact"
              icon={<Users />}
              title={q ? 'No students match' : 'No students yet'}
              description={
                q
                  ? 'Try another name or email.'
                  : 'Share the invite link, email invites or import a CSV file.'
              }
            />
          }
        />
      </CardBody>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        tone="danger"
        title={`Remove ${removing?.name ?? 'this student'} from ${batchName}?`}
        description="They stop seeing this batch’s classes and work. Their past attendance, marks and submissions are kept, and you can add them back any time."
        confirmLabel="Remove student"
        onConfirm={async () => {
          if (!removing) return;
          const res = await remove.execute({ batchId, studentId: removing.studentId });
          if (!res.ok) throw new Error(res.error.message);
          toast.success(`${removing.name} removed from ${batchName}`);
          setRemoving(null);
          router.refresh();
        }}
      />
    </Card>
  );
}

export interface PendingRow {
  inviteId: string;
  email: string;
  sentOn: string | null;
  expired: boolean;
}

export function PendingInvites({ rows }: { rows: PendingRow[] }) {
  const router = useRouter();
  const resend = useAction(resendInviteAction, {
    onSuccess: () => {
      toast.success('Invite sent again');
      router.refresh();
    },
  });
  const revoke = useAction(revokeInviteAction, { silent: true });
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader
        title="Waiting to join"
        description={`${rows.length} email invite${rows.length === 1 ? '' : 's'} not accepted yet`}
        info="Each email invite works once for 14 days. Send it again to extend it."
      />
      <CardBody className="pt-0">
        <List>
          {rows.map((r) => (
            <ListItem
              key={r.inviteId}
              title={r.email}
              description={r.expired ? 'Expired' : r.sentOn ? `Sent ${r.sentOn}` : 'Not sent yet'}
              trailing={
                <span className="flex gap-1.5">
                  <Button
                    size="sm"
                    iconLeft={<MailPlus />}
                    loading={resend.isPending}
                    onClick={() => resend.execute({ inviteId: r.inviteId })}
                  >
                    Send again
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button size="sm" variant="danger-ghost" iconLeft={<Trash2 />}>
                        Cancel invite
                      </Button>
                    }
                    tone="danger"
                    title={`Cancel the invite to ${r.email}?`}
                    description="The link in their email stops working. They stay on the roster; remove them from the list above if needed."
                    confirmLabel="Cancel invite"
                    cancelLabel="Keep it"
                    onConfirm={async () => {
                      const res = await revoke.execute({ inviteId: r.inviteId });
                      if (!res.ok) throw new Error(res.error.message);
                      toast.success('Invite cancelled');
                      router.refresh();
                    }}
                  />
                </span>
              }
            />
          ))}
        </List>
      </CardBody>
    </Card>
  );
}
