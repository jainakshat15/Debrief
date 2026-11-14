'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, ShieldCheck, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Cluster } from '@/components/ui/cluster';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { SearchInput } from '@/components/ui/search-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { toast } from '@/components/ui/toast';
import { sendPasswordResetAction, setUserAdminAction, setUserSuspendedAction } from '../actions';
import { formatCount } from '../format';
import type { AdminUserRow, UserRoleFilter } from '../server/users';
import { UrlPagination, useUrlState } from './url-state';
import { useAdminAction } from './use-admin-action';

type Row = Omit<AdminUserRow, 'lastActiveAt' | 'createdAt'> & {
  lastActiveAt: string | null;
  createdAt: string | null;
};

const ROLE_OPTIONS: { value: UserRoleFilter; label: string }[] = [
  { value: 'all', label: 'Everyone' },
  { value: 'teacher', label: 'Teachers' },
  { value: 'student', label: 'Students' },
  { value: 'admin', label: 'Admins' },
  { value: 'suspended', label: 'Suspended' },
];

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Workspace admin',
  teacher: 'Teacher',
  student: 'Student',
};

type Pending = {
  kind: 'suspend' | 'restore' | 'grant' | 'revoke' | 'reset';
  userId: string;
  name: string;
} | null;

/** Confirm dialogs for user actions (shared by the list and the detail page). */
function UserActionDialog({ pending, onClose }: { pending: Pending; onClose: () => void }) {
  const suspend = useAdminAction(setUserSuspendedAction, { quietErrors: true });
  const admin = useAdminAction(setUserAdminAction, { quietErrors: true });
  const reset = useAdminAction(sendPasswordResetAction, {
    quietErrors: true,
    success: (d) => `Reset email sent to ${d.email}`,
  });
  if (!pending) return null;
  const copy = {
    suspend: {
      title: `Suspend ${pending.name}?`,
      description:
        'They are signed out everywhere and can’t sign in until you restore the account. Their data stays.',
      confirm: 'Suspend account',
      tone: 'danger' as const,
    },
    restore: {
      title: `Restore ${pending.name}?`,
      description: 'They can sign in again straight away.',
      confirm: 'Restore account',
      tone: 'default' as const,
    },
    grant: {
      title: `Make ${pending.name} a platform admin?`,
      description: 'Admins can change every feature, price, AI model and account on the platform.',
      confirm: 'Make admin',
      tone: 'default' as const,
    },
    revoke: {
      title: `Remove ${pending.name} as platform admin?`,
      description: 'They keep their account but lose the admin console. The last admin can’t be removed.',
      confirm: 'Remove admin',
      tone: 'danger' as const,
    },
    reset: {
      title: `Send ${pending.name} a password reset email?`,
      description:
        'They get a link that works for one hour. Their current sessions end when they set a new password.',
      confirm: 'Send reset email',
      tone: 'default' as const,
    },
  }[pending.kind];
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirm}
      tone={copy.tone}
      onConfirm={async () => {
        const id = pending.userId;
        const res =
          pending.kind === 'suspend' || pending.kind === 'restore'
            ? await suspend.execute({ userId: id, suspended: pending.kind === 'suspend' })
            : pending.kind === 'grant' || pending.kind === 'revoke'
              ? await admin.execute({ userId: id, admin: pending.kind === 'grant' })
              : await reset.execute({ userId: id });
        if (!res.ok) throw new Error(res.error.message);
        if (pending.kind !== 'reset') {
          toast.success(
            {
              suspend: `${pending.name} suspended`,
              restore: `${pending.name} restored`,
              grant: `${pending.name} is now a platform admin`,
              revoke: `${pending.name} is no longer a platform admin`,
            }[pending.kind],
          );
        }
        onClose();
      }}
    />
  );
}

export function UsersTable({
  rows,
  page,
  pageCount,
  total,
  role,
  viewerId,
}: {
  rows: Row[];
  page: number;
  pageCount: number;
  total: number;
  role: UserRoleFilter;
  viewerId: string;
}) {
  const router = useRouter();
  const url = useUrlState();
  const [pending, setPending] = useState<Pending>(null);
  return (
    <Card>
      <CardHeader
        title={`${formatCount(total)} ${role === 'all' ? 'people' : (ROLE_OPTIONS.find((o) => o.value === role)?.label ?? '').toLowerCase()}`}
        info="Roles come from workspace memberships (a person can teach in one workspace and study in another). Last active = the latest recorded activity or visit."
      />
      <CardBody className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <SegmentedControl<UserRoleFilter>
            aria-label="Show"
            options={ROLE_OPTIONS}
            value={role}
            onValueChange={(v) => url.set({ role: v === 'all' ? null : v })}
            size="sm"
          />
          <SearchInput
            label="Search people"
            placeholder="Name or email"
            defaultValue={url.get('q')}
            debounceMs={300}
            onValueChange={(v) => url.set({ q: v || null })}
          />
        </div>
        <DataTable
          data={rows}
          getRowId={(r) => r.userId}
          getRowLabel={(r) => r.name}
          caption="People"
          captionHidden
          onRowClick={(r) => router.push(`/admin/users/${r.userId}`)}
          rowActions={(r) => [
            { label: 'View summary', onSelect: () => router.push(`/admin/users/${r.userId}`) },
            ...(r.roles.includes('teacher')
              ? [{ label: 'View usage', onSelect: () => router.push(`/admin/usage/${r.userId}`) }]
              : []),
            {
              label: 'Send password reset',
              icon: <KeyRound />,
              disabled: r.suspended,
              onSelect: () => setPending({ kind: 'reset', userId: r.userId, name: r.name }),
            },
            r.isAdmin
              ? {
                  label: 'Remove admin',
                  icon: <ShieldOff />,
                  onSelect: () => setPending({ kind: 'revoke', userId: r.userId, name: r.name }),
                }
              : {
                  label: 'Make admin',
                  icon: <ShieldCheck />,
                  disabled: r.suspended,
                  onSelect: () => setPending({ kind: 'grant', userId: r.userId, name: r.name }),
                },
            r.suspended
              ? {
                  label: 'Restore account',
                  icon: <UserCheck />,
                  onSelect: () => setPending({ kind: 'restore', userId: r.userId, name: r.name }),
                }
              : {
                  label: 'Suspend account',
                  icon: <UserX />,
                  tone: 'danger' as const,
                  disabled: r.userId === viewerId,
                  onSelect: () => setPending({ kind: 'suspend', userId: r.userId, name: r.name }),
                },
          ]}
          columns={[
            {
              id: 'name',
              header: 'Person',
              sortValue: (r) => r.name,
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-caption text-ink-3">{r.email}</span>
                </span>
              ),
            },
            {
              id: 'roles',
              header: 'Roles',
              cell: (r) => (
                <Cluster gap="xs">
                  {r.isAdmin && <Badge tone="accent">Platform admin</Badge>}
                  {r.roles.map((x) => (
                    <Badge key={x} tone="neutral">
                      {ROLE_LABEL[x] ?? x}
                    </Badge>
                  ))}
                  {r.suspended && <Badge tone="danger">Suspended</Badge>}
                  {!r.isAdmin && !r.roles.length && !r.suspended && (
                    <span className="text-small text-ink-3">No workspace</span>
                  )}
                </Cluster>
              ),
            },
            {
              id: 'ws',
              header: 'Workspaces',
              align: 'right',
              sortValue: (r) => r.workspaces,
              cell: (r) => formatCount(r.workspaces),
            },
            {
              id: 'last',
              header: 'Last active',
              sortValue: (r) => r.lastActiveAt ?? '',
              cell: (r) =>
                r.lastActiveAt
                  ? new Date(r.lastActiveAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })
                  : '—',
            },
          ]}
          emptyState={
            <EmptyState
              title="Nobody matches"
              description="Try another name, email or filter."
              size="compact"
            />
          }
        />
        <UrlPagination page={page} pageCount={pageCount} label="People pages" />
      </CardBody>
      <UserActionDialog pending={pending} onClose={() => setPending(null)} />
    </Card>
  );
}

export function UserActions({
  userId,
  name,
  isAdmin,
  suspended,
  isSelf,
}: {
  userId: string;
  name: string;
  isAdmin: boolean;
  suspended: boolean;
  isSelf: boolean;
}) {
  const [pending, setPending] = useState<Pending>(null);
  return (
    <>
      <Cluster gap="sm">
        <Button
          iconLeft={<KeyRound />}
          disabled={suspended}
          onClick={() => setPending({ kind: 'reset', userId, name })}
        >
          Send password reset
        </Button>
        {isAdmin ? (
          <Button iconLeft={<ShieldOff />} onClick={() => setPending({ kind: 'revoke', userId, name })}>
            Remove admin
          </Button>
        ) : (
          <Button
            iconLeft={<ShieldCheck />}
            disabled={suspended}
            onClick={() => setPending({ kind: 'grant', userId, name })}
          >
            Make admin
          </Button>
        )}
        {suspended ? (
          <Button iconLeft={<UserCheck />} onClick={() => setPending({ kind: 'restore', userId, name })}>
            Restore account
          </Button>
        ) : (
          <Button
            variant="danger-ghost"
            iconLeft={<UserX />}
            disabled={isSelf}
            onClick={() => setPending({ kind: 'suspend', userId, name })}
          >
            Suspend account
          </Button>
        )}
      </Cluster>
      <UserActionDialog pending={pending} onClose={() => setPending(null)} />
    </>
  );
}
