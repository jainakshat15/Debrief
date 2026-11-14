'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { StatusBadge } from '@/components/ui/status-badge';
import { Switch } from '@/components/ui/switch';
import { FEATURE_CATALOG, FEATURE_CATEGORIES } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey, type FeatureStatus } from '@/lib/features/keys';
import { createInstituteAction, setInstitutePolicyAction, setInstituteStatusAction } from '../actions';
import { formatCount } from '../format';
import type { InstituteRow } from '../server/institutes';
import { UrlPagination, useUrlState } from './url-state';
import { useAdminAction } from './use-admin-action';

export function CreateInstituteButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const create = useAdminAction(createInstituteAction, {
    quietErrors: true,
    success: (_, i) => `${i.name} created`,
    onSuccess: (d) => {
      setOpen(false);
      router.push(`/admin/institutes/${d.orgId}`);
    },
  });
  const fe = create.fieldErrors;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setName('');
          setOwnerEmail('');
          create.reset();
        }
      }}
    >
      <Button variant="primary" iconLeft={<Plus />} onClick={() => setOpen(true)}>
        Create institute
      </Button>
      <DialogContent size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create.execute({ name, ownerEmail });
          }}
          noValidate
        >
          <DialogHeader>
            <DialogTitle>Create an institute</DialogTitle>
            <DialogDescription>
              A shared workspace for a school or coaching centre. The owner manages its teachers, students and
              features.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-4">
            <Field label="Institute name" required error={fe?.name?.[0]}>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            </Field>
            <Field
              label="Owner’s email"
              required
              hint="They must already have a Debrief account."
              error={fe?.ownerEmail?.[0]}
            >
              <Input type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
            </Field>
            {create.error && !fe && (
              <p role="alert" className="text-small text-danger">
                {create.error.message}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={create.isPending}>
              Create institute
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InstitutesTable({
  rows,
  page,
  pageCount,
}: {
  rows: InstituteRow[];
  page: number;
  pageCount: number;
}) {
  const router = useRouter();
  const url = useUrlState();
  return (
    <Card>
      <CardHeader
        title="Institutes"
        info="Shared workspaces. Counts are people with that role in the institute (one person can hold several roles)."
        actions={
          <SearchInput
            label="Search institutes"
            placeholder="Search institutes"
            defaultValue={url.get('q')}
            debounceMs={300}
            onValueChange={(v) => url.set({ q: v || null })}
          />
        }
      />
      <CardBody className="flex flex-col gap-3">
        <DataTable
          data={rows}
          getRowId={(r) => r.orgId}
          getRowLabel={(r) => r.name}
          caption="Institutes"
          captionHidden
          onRowClick={(r) => router.push(`/admin/institutes/${r.orgId}`)}
          columns={[
            {
              id: 'name',
              header: 'Institute',
              sortValue: (r) => r.name,
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="font-semibold text-accent-ink">{r.name}</span>
                  <span className="text-caption text-ink-3">/{r.slug}</span>
                </span>
              ),
            },
            {
              id: 'owner',
              header: 'Owner',
              cell: (r) => (
                <span className="flex flex-col">
                  <span>{r.ownerName}</span>
                  <span className="text-caption text-ink-3">{r.ownerEmail}</span>
                </span>
              ),
            },
            {
              id: 'teachers',
              header: 'Teachers',
              align: 'right',
              sortValue: (r) => r.teachers,
              cell: (r) => formatCount(r.teachers),
            },
            {
              id: 'students',
              header: 'Students',
              align: 'right',
              sortValue: (r) => r.students,
              cell: (r) => formatCount(r.students),
            },
            {
              id: 'batches',
              header: 'Batches',
              align: 'right',
              sortValue: (r) => r.batches,
              cell: (r) => formatCount(r.batches),
            },
            {
              id: 'blocked',
              header: 'Blocked features',
              align: 'right',
              sortValue: (r) => r.blockedFeatures,
              cell: (r) => formatCount(r.blockedFeatures),
            },
            {
              id: 'status',
              header: 'Status',
              cell: (r) => (
                <StatusBadge status={r.status} map={{ suspended: { label: 'Suspended', tone: 'danger' } }} />
              ),
            },
          ]}
          emptyState={
            <EmptyState
              icon={<Building2 />}
              title={url.get('q') ? 'No institute matches' : 'No institutes yet'}
              description={
                url.get('q') ? 'Try a different name.' : 'Create one for a school or coaching centre.'
              }
              action={url.get('q') ? undefined : <CreateInstituteButton />}
              size="compact"
            />
          }
        />
        <UrlPagination page={page} pageCount={pageCount} label="Institute pages" />
      </CardBody>
    </Card>
  );
}

export function InstituteStatusButton({
  orgId,
  name,
  status,
}: {
  orgId: string;
  name: string;
  status: string;
}) {
  const suspended = status === 'suspended';
  const run = useAdminAction(setInstituteStatusAction, {
    quietErrors: true,
    success: (d) => (d.status === 'suspended' ? `${name} suspended` : `${name} is active again`),
  });
  return (
    <ConfirmDialog
      trigger={
        <Button variant={suspended ? 'secondary' : 'danger-ghost'}>
          {suspended ? `Reactivate ${name}` : `Suspend ${name}`}
        </Button>
      }
      tone={suspended ? 'default' : 'danger'}
      title={suspended ? `Reactivate ${name}?` : `Suspend ${name}?`}
      description={
        suspended
          ? 'Its teachers and students can use the workspace again.'
          : 'Teachers and students lose access to this workspace until you reactivate it. Nothing is deleted.'
      }
      confirmLabel={suspended ? 'Reactivate institute' : 'Suspend institute'}
      onConfirm={async () => {
        const res = await run.execute({ orgId, status: suspended ? 'active' : 'suspended' });
        if (!res.ok) throw new Error(res.error.message);
      }}
    />
  );
}

export function InstitutePolicyCard({
  orgId,
  policy,
  platform,
}: {
  orgId: string;
  policy: Record<FeatureKey, boolean>;
  platform: Record<FeatureKey, FeatureStatus>;
}) {
  const toggle = useAdminAction(setInstitutePolicyAction, {
    success: (d, i) =>
      `${FEATURE_CATALOG[i.key].name} ${d.allowed ? 'allowed' : 'blocked'} in this institute`,
  });
  return (
    <Card>
      <CardHeader
        title="Feature policy"
        info="Which platform features teachers may use inside this institute. Blocking one hides it for every teacher here (and their students) without touching their other workspaces. The institute owner can change this too."
      />
      <CardBody className="flex flex-col gap-5">
        {FEATURE_CATEGORIES.map((cat) => {
          const keys = FEATURE_KEYS.filter((k) => FEATURE_CATALOG[k].category === cat.key);
          if (!keys.length) return null;
          return (
            <div key={cat.key} className="flex flex-col gap-2">
              <h3 className="eyebrow">{cat.label}</h3>
              {keys.map((k) => (
                <Switch
                  key={k}
                  labelPosition="start"
                  label={FEATURE_CATALOG[k].name}
                  description={
                    platform[k] === 'off'
                      ? 'Off for the whole platform'
                      : platform[k] === 'beta'
                        ? 'In beta on the platform'
                        : undefined
                  }
                  checked={policy[k]}
                  disabled={toggle.isPending}
                  onCheckedChange={(v) => void toggle.execute({ orgId, key: k, allowed: v })}
                  className="justify-between"
                />
              ))}
            </div>
          );
        })}
      </CardBody>
    </Card>
  );
}
