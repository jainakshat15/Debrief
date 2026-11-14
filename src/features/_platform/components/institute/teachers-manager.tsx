'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, ShieldCheck, ShieldOff, Trash2, UserMinus, Users } from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  List,
  ListItem,
  RadioGroup,
  RadioGroupItem,
  TagInput,
  Textarea,
  type RowAction,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import {
  inviteMembersAction,
  removeMemberAction,
  revokeMemberInviteAction,
  setMemberAdminAction,
} from '../../actions/institute';
import { validateEmailTag } from '../batches/add-students-card';

export interface MemberRow {
  userId: string;
  name: string;
  email: string;
  roles: string[];
  batchCount: number;
  joinedOn: string;
  isYou: boolean;
}

export interface InviteRow {
  inviteId: string;
  email: string;
  role: string;
  sentOn: string | null;
  expired: boolean;
}

const ROLE_TONE = { owner: 'accent', admin: 'info', teacher: 'neutral' } as const;

export function TeachersManager({
  orgId,
  orgName,
  canManageAdmins,
  members,
  invites,
}: {
  orgId: string;
  orgName: string;
  canManageAdmins: boolean;
  members: MemberRow[];
  invites: InviteRow[];
}) {
  const router = useRouter();
  const [emails, setEmails] = useState<string[]>([]);
  const [role, setRole] = useState<'teacher' | 'admin'>('teacher');
  const [message, setMessage] = useState('');
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const invite = useAction(inviteMembersAction, {
    onSuccess: (d) => {
      setEmails([]);
      setMessage('');
      if (d.invited.length)
        toast.success(`Invites sent to ${d.invited.length} ${d.invited.length === 1 ? 'person' : 'people'}`);
      if (d.alreadyMembers.length)
        toast.info(
          `${d.alreadyMembers.join(', ')} already ${d.alreadyMembers.length === 1 ? 'has' : 'have'} that role`,
        );
      router.refresh();
    },
  });
  const setAdmin = useAction(setMemberAdminAction, {
    onSuccess: (d) => {
      toast.success(d.admin ? 'Made an admin' : 'Admin role removed');
      router.refresh();
    },
  });
  const remove = useAction(removeMemberAction, { silent: true });
  const revoke = useAction(revokeMemberInviteAction, { silent: true });

  const actionsFor = (m: MemberRow): RowAction<MemberRow>[] => {
    if (m.roles.includes('owner') || m.isYou) return [];
    const out: RowAction<MemberRow>[] = [];
    if (canManageAdmins)
      out.push(
        m.roles.includes('admin')
          ? {
              label: 'Remove admin role',
              icon: <ShieldOff />,
              onSelect: () => setAdmin.execute({ orgId, userId: m.userId, admin: false }),
            }
          : {
              label: 'Make admin',
              icon: <ShieldCheck />,
              onSelect: () => setAdmin.execute({ orgId, userId: m.userId, admin: true }),
            },
      );
    if (canManageAdmins || !m.roles.includes('admin'))
      out.push({
        label: `Remove from ${orgName}`,
        icon: <UserMinus />,
        tone: 'danger',
        onSelect: () => setRemoving(m),
      });
    return out;
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid content-start gap-5">
        <Card>
          <CardHeader
            title="Teachers and admins"
            description={`${members.length} ${members.length === 1 ? 'person' : 'people'} at ${orgName}`}
            info="Admins can invite people, set the feature policy and change branding. Only the owner can make or remove admins."
          />
          <CardBody className="pt-0">
            <DataTable
              data={members}
              getRowId={(m) => m.userId}
              getRowLabel={(m) => m.name}
              caption="Teachers and admins"
              captionHidden
              columns={[
                {
                  id: 'name',
                  header: 'Name',
                  sortValue: (m) => m.name.toLowerCase(),
                  cell: (m) => (
                    <span className="flex items-center gap-2.5">
                      <Avatar name={m.name} size="sm" decorative />
                      <span className="grid min-w-0">
                        <span className="truncate font-semibold text-ink">
                          {m.name}
                          {m.isYou ? ' (you)' : ''}
                        </span>
                        <span className="truncate text-caption text-ink-3">{m.email}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  id: 'roles',
                  header: 'Role',
                  cell: (m) => (
                    <span className="flex flex-wrap gap-1">
                      {m.roles
                        .filter((r): r is keyof typeof ROLE_TONE => r in ROLE_TONE)
                        .map((r) => (
                          <Badge key={r} tone={ROLE_TONE[r]}>
                            {r.charAt(0).toUpperCase() + r.slice(1)}
                          </Badge>
                        ))}
                    </span>
                  ),
                },
                {
                  id: 'batches',
                  header: 'Batches',
                  align: 'right',
                  sortValue: (m) => m.batchCount,
                  cell: (m) => m.batchCount,
                },
                { id: 'joined', header: 'Joined', cell: (m) => m.joinedOn, hideOnMobile: true },
              ]}
              rowActions={actionsFor}
              emptyState={
                <EmptyState
                  size="compact"
                  icon={<Users />}
                  title="No teachers yet"
                  description="Invite your first teacher with the form."
                />
              }
            />
          </CardBody>
        </Card>
        {invites.length > 0 && (
          <Card>
            <CardHeader title="Waiting to join" description="Invites that haven’t been accepted yet." />
            <CardBody className="pt-0">
              <List>
                {invites.map((i) => (
                  <ListItem
                    key={i.inviteId}
                    title={i.email}
                    description={`${i.role === 'admin' ? 'Admin' : 'Teacher'} · ${i.expired ? 'expired' : i.sentOn ? `sent ${i.sentOn}` : 'not sent'}`}
                    trailing={
                      <ConfirmDialog
                        trigger={
                          <Button size="sm" variant="danger-ghost" iconLeft={<Trash2 />}>
                            Cancel invite
                          </Button>
                        }
                        tone="danger"
                        title={`Cancel the invite to ${i.email}?`}
                        description="The link in their email stops working."
                        confirmLabel="Cancel invite"
                        cancelLabel="Keep it"
                        onConfirm={async () => {
                          const res = await revoke.execute({ orgId, inviteId: i.inviteId });
                          if (!res.ok) throw new Error(res.error.message);
                          toast.success('Invite cancelled');
                          router.refresh();
                        }}
                      />
                    }
                  />
                ))}
              </List>
            </CardBody>
          </Card>
        )}
      </div>
      <Card className="h-fit">
        <CardHeader title="Invite people" description={`They get an email with a link to join ${orgName}.`} />
        <CardBody className="grid gap-4">
          <Field
            label="Emails"
            hint="Separate with commas or new lines."
            error={invite.fieldErrors?.emails?.[0]}
          >
            <TagInput
              value={emails}
              onValueChange={setEmails}
              validate={validateEmailTag}
              maxTags={200}
              placeholder="teacher@school.edu"
            />
          </Field>
          <RadioGroup
            value={role}
            onValueChange={(v) => setRole(v === 'admin' ? 'admin' : 'teacher')}
            aria-label="Role"
            variant="card"
          >
            <RadioGroupItem
              variant="card"
              value="teacher"
              label="Teacher"
              description="Teaches classes in this institute"
            />
            <RadioGroupItem
              variant="card"
              value="admin"
              label="Admin"
              description="Manages teachers, features and branding"
              disabled={!canManageAdmins}
            />
          </RadioGroup>
          <Field label="Message" optional>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              minRows={2}
              maxLength={500}
            />
          </Field>
          <Button
            variant="primary"
            iconLeft={<Mail />}
            disabled={!emails.length}
            loading={invite.isPending}
            onClick={() => invite.execute({ orgId, emails, role, message })}
          >
            {emails.length > 1 ? `Send ${emails.length} invites` : 'Send invite'}
          </Button>
        </CardBody>
      </Card>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        tone="danger"
        title={`Remove ${removing?.name ?? 'this teacher'} from ${orgName}?`}
        description="They stop teaching here straight away. Their batches, classes and content stay with the institute."
        confirmLabel="Remove teacher"
        onConfirm={async () => {
          if (!removing) return;
          const res = await remove.execute({ orgId, userId: removing.userId });
          if (!res.ok) throw new Error(res.error.message);
          toast.success(`${removing.name} removed`);
          setRemoving(null);
          router.refresh();
        }}
      />
    </div>
  );
}
