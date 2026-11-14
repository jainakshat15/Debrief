'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, LogOut, Plus, User } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Link,
  List,
  ListItem,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { leaveInstituteAction, switchWorkspaceAction } from '../../actions/account';

export interface WorkspaceRow {
  orgId: string;
  name: string;
  type: 'personal' | 'institute';
  roles: string[];
  slug: string;
  active: boolean;
}

export interface OpenInvite {
  id: string;
  orgName: string;
  role: string;
  inviterName: string;
  url: string;
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  teacher: 'Teacher',
  student: 'Student',
};

export function WorkspacesSettings({
  workspaces,
  invites,
}: {
  workspaces: WorkspaceRow[];
  invites: OpenInvite[];
}) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<WorkspaceRow | null>(null);
  const leave = useAction(leaveInstituteAction, { silent: true });
  const switchTo = useAction(switchWorkspaceAction, {
    onSuccess: () => {
      toast.success('Workspace switched');
      router.refresh();
    },
  });
  return (
    <div className="grid max-w-3xl gap-5">
      {invites.length > 0 && (
        <Card variant="soft">
          <CardHeader title="Invites for you" description="Institutes that invited you to teach with them." />
          <CardBody className="pt-0">
            <List>
              {invites.map((i) => (
                <ListItem
                  key={i.id}
                  leading={<Building2 aria-hidden className="size-5 text-ink-3" />}
                  title={i.orgName}
                  description={`${i.inviterName} invited you as ${i.role === 'admin' ? 'an admin' : 'a teacher'}`}
                  trailing={
                    <Button asChild size="sm" variant="primary">
                      <Link href={i.url} variant="plain">
                        Review invite
                      </Link>
                    </Button>
                  }
                />
              ))}
            </List>
          </CardBody>
        </Card>
      )}
      <Card>
        <CardHeader
          title="Your workspaces"
          description="Your personal workspace and the institutes you teach in. Your features and AI quality apply in all of them; an institute can limit features in its classes."
          actions={
            <Button asChild size="sm" iconLeft={<Plus />}>
              <Link href="/institute/new" variant="plain">
                Create an institute
              </Link>
            </Button>
          }
        />
        <CardBody className="pt-0">
          <List>
            {workspaces.map((w) => (
              <ListItem
                key={w.orgId}
                leading={
                  w.type === 'personal' ? (
                    <User aria-hidden className="size-5 text-ink-3" />
                  ) : (
                    <Building2 aria-hidden className="size-5 text-ink-3" />
                  )
                }
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {w.type === 'personal' ? 'Personal workspace' : w.name}
                    {w.active && <Badge tone="accent">Active</Badge>}
                  </span>
                }
                description={w.roles.map((r) => ROLE_LABEL[r] ?? r).join(' · ')}
                trailing={
                  <span className="flex flex-wrap gap-1.5">
                    {!w.active && w.roles.includes('teacher') && (
                      <Button
                        size="sm"
                        loading={switchTo.isPending}
                        onClick={() => switchTo.execute(w.orgId)}
                      >
                        Switch to it
                      </Button>
                    )}
                    {w.type === 'institute' && (w.roles.includes('owner') || w.roles.includes('admin')) && (
                      <Button asChild size="sm" variant="secondary">
                        <Link href={`/institute/${w.slug}`} variant="plain">
                          Open console
                        </Link>
                      </Button>
                    )}
                    {w.type === 'institute' && !w.roles.includes('owner') && (
                      <Button
                        size="sm"
                        variant="danger-ghost"
                        iconLeft={<LogOut />}
                        onClick={() => setLeaving(w)}
                      >
                        Leave
                      </Button>
                    )}
                  </span>
                }
              />
            ))}
          </List>
        </CardBody>
      </Card>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(o) => !o && setLeaving(null)}
        tone="danger"
        title={`Leave ${leaving?.name ?? 'this institute'}?`}
        description="You stop teaching there right away. Your batches and classes in it stay with the institute. They can invite you again later."
        confirmLabel={`Leave ${leaving?.name ?? 'institute'}`}
        onConfirm={async () => {
          if (!leaving) return;
          const res = await leave.execute({ orgId: leaving.orgId });
          if (!res.ok) throw new Error(res.error.message);
          toast.success(`You left ${leaving.name}`);
          setLeaving(null);
          router.refresh();
        }}
      />
    </div>
  );
}
