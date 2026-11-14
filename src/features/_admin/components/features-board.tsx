'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { FlaskConical, Pencil, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Cluster } from '@/components/ui/cluster';
import { Combobox } from '@/components/ui/combobox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
import { FilterBar } from '@/components/ui/filter-bar';
import { IconButton } from '@/components/ui/icon-button';
import { InfoTip } from '@/components/ui/info-tip';
import { NumberInput } from '@/components/ui/number-input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Stack } from '@/components/ui/stack';
import { StatusBadge } from '@/components/ui/status-badge';
import { Textarea } from '@/components/ui/textarea';
import { FEATURE_CATALOG, FEATURE_CATEGORIES } from '@/lib/features/catalog';
import type { FeatureKey, FeatureStatus } from '@/lib/features/keys';
import { formatINR, paiseToRupees } from '@/lib/money';
import {
  previewFeatureChangeAction,
  setFeatureBetaAction,
  setFeatureNoteAction,
  setFeaturePriceAction,
  setFeatureStatusAction,
} from '../actions';
import { formatCount, formatPct } from '../format';
import type { AdminFeatureRow, FeatureImpact } from '../server/features';
import { useAdminAction } from './use-admin-action';

export interface BetaCandidates {
  teachers: { id: string; name: string; email: string }[];
  orgs: { id: string; name: string; type: string }[];
}

const STATUS_OPTIONS: { value: FeatureStatus; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'beta', label: 'Beta' },
  { value: 'on', label: 'On' },
];

const STATUS_WORD: Record<FeatureStatus, string> = { off: 'Off', beta: 'Beta', on: 'On' };

function names(keys: readonly FeatureKey[]) {
  return keys.map((k) => FEATURE_CATALOG[k].name).join(', ');
}

/** Plain-language description of what a status change does. */
function impactText(f: AdminFeatureRow, impact: FeatureImpact) {
  const parts: string[] = [];
  const others = impact.affectedKeys.filter((k) => k !== f.key);
  if (impact.to === 'off') {
    parts.push(
      impact.teachersLosing === 0
        ? 'No teacher uses this right now.'
        : `${formatCount(impact.teachersLosing)} teacher${impact.teachersLosing === 1 ? '' : 's'} use${impact.teachersLosing === 1 ? 's' : ''} this and will lose it straight away.`,
    );
  } else if (impact.to === 'beta') {
    parts.push(
      impact.teachersLosing === 0
        ? 'Every teacher who uses it is on the beta list, so nobody loses access.'
        : `${formatCount(impact.teachersLosing)} teacher${impact.teachersLosing === 1 ? '' : 's'} not on the beta list will lose it.`,
    );
    if (impact.teachersGaining > 0)
      parts.push(
        `${formatCount(impact.teachersGaining)} teacher${impact.teachersGaining === 1 ? '' : 's'} on the list will get it.`,
      );
  } else {
    parts.push(
      impact.teachersGaining === 0
        ? 'Every teacher can now choose it in Settings → Features.'
        : `${formatCount(impact.teachersGaining)} teacher${impact.teachersGaining === 1 ? '' : 's'} who already selected it get${impact.teachersGaining === 1 ? 's' : ''} it straight away; everyone else can choose it.`,
    );
  }
  if (impact.teachersLosing > 0 && others.length)
    parts.push(`Features that depend on it go dark too: ${names(others)}.`);
  if (impact.studentsLosing > 0 && impact.studentLosses.length) {
    parts.push(
      `Their ${formatCount(impact.studentsLosing)} student${impact.studentsLosing === 1 ? '' : 's'} lose: ${impact.studentLosses
        .map((l) => l.benefit.replace(/\.$/, '').toLowerCase())
        .join('; ')}.`,
    );
  }
  if (impact.teachersLosing > 0) parts.push('Their data is kept; turning it back on restores everything.');
  if (impact.blockedBy.length)
    parts.push(
      `It stays unavailable until ${names(impact.blockedBy)} ${impact.blockedBy.length === 1 ? 'is' : 'are'} on.`,
    );
  return parts;
}

export function FeaturesBoard({
  features,
  candidates,
}: {
  features: AdminFeatureRow[];
  candidates: BetaCandidates;
}) {
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return features.filter(
      (f) =>
        (!needle || f.name.toLowerCase().includes(needle) || f.key.includes(needle)) &&
        (statusFilter.length === 0 || statusFilter.includes(f.status)),
    );
  }, [features, q, statusFilter]);

  return (
    <Stack gap="lg">
      <FilterBar
        search={{ value: q, onValueChange: setQ, placeholder: 'Search features', label: 'Search features' }}
        filters={[
          {
            id: 'status',
            label: 'Status',
            options: STATUS_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
              count: features.filter((f) => f.status === o.value).length,
            })),
            value: statusFilter,
            onChange: setStatusFilter,
          },
        ]}
        resultLabel={`${visible.length} feature${visible.length === 1 ? '' : 's'}`}
      />
      {visible.length === 0 ? (
        <EmptyState
          title="No features match"
          description="Clear the search or the status filter to see every feature."
          size="compact"
        />
      ) : (
        FEATURE_CATEGORIES.map((cat) => {
          const rows = visible.filter((f) => f.category === cat.key);
          if (!rows.length) return null;
          return (
            <section key={cat.key} aria-labelledby={`cat-${cat.key}`} className="flex flex-col gap-3">
              <h2 id={`cat-${cat.key}`} className="eyebrow">
                {cat.label}
              </h2>
              {rows.map((f) => (
                <FeatureCard key={f.key} feature={f} candidates={candidates} all={features} />
              ))}
            </section>
          );
        })
      )}
    </Stack>
  );
}

function FeatureCard({
  feature: f,
  candidates,
  all,
}: {
  feature: AdminFeatureRow;
  candidates: BetaCandidates;
  all: AdminFeatureRow[];
}) {
  const [pending, setPending] = useState<{ to: FeatureStatus; impact: FeatureImpact } | null>(null);
  const preview = useAdminAction(previewFeatureChangeAction);
  const setStatus = useAdminAction(setFeatureStatusAction, {
    quietErrors: true,
    success: (d) => `${f.name} is now ${STATUS_WORD[d.status].toLowerCase()}`,
  });
  const statusOf = (k: FeatureKey) => all.find((x) => x.key === k)?.status ?? 'off';
  const offDeps = f.dependsOn.filter((d) => statusOf(d) === 'off');

  async function choose(to: FeatureStatus) {
    if (to === f.status) return;
    const res = await preview.execute({ key: f.key, status: to });
    if (res.ok) setPending({ to, impact: res.data });
  }

  const adoptionPct = formatPct(f.adopters, f.eligibleTeachers);

  return (
    <Card data-testid={`feature-${f.key}`}>
      <CardHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {f.name}
            <StatusBadge status={f.status} map={{ beta: { label: 'Beta', tone: 'info' } }} />
          </span>
        }
        description={f.description}
        actions={
          <SegmentedControl<FeatureStatus>
            aria-label={`Status of ${f.name}`}
            options={STATUS_OPTIONS}
            value={f.status}
            onValueChange={(v) => void choose(v)}
            disabled={preview.isPending || setStatus.isPending}
            size="sm"
          />
        }
      />
      <CardBody className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-3 text-small md:grid-cols-4">
          <Metric
            label="Price"
            info="Monthly price teachers pay for this feature (INR, before tax). Change it here or on the Pricing page."
            value={
              <span className="inline-flex items-center gap-1">
                {formatINR(f.pricePaise)}/mo <PriceEditor feature={f} />
              </span>
            }
          />
          <Metric
            label="Adoption"
            info="Active teachers who selected this feature, out of all active teachers."
            value={`${formatCount(f.adopters)} of ${formatCount(f.eligibleTeachers)} (${adoptionPct})`}
          />
          <Metric
            label="Usage, 30 days"
            info="Usage events recorded for this feature in the last 30 days, by teachers and students."
            value={formatCount(f.events30d)}
          />
          <Metric
            label="Students get"
            info="The student side of the feature, shown to students of teachers who have it."
            value={f.studentFacing ? 'Yes' : 'Teachers only'}
          />
        </dl>
        {(f.dependsOn.length > 0 || f.dependants.length > 0) && (
          <Cluster gap="sm" className="text-small text-ink-2">
            {f.dependsOn.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                Needs:
                {f.dependsOn.map((d) => (
                  <Chip key={d} tone={statusOf(d) === 'off' ? 'warning' : 'neutral'}>
                    {FEATURE_CATALOG[d].name}
                    {statusOf(d) === 'off' ? ' (off)' : ''}
                  </Chip>
                ))}
              </span>
            )}
            {f.dependants.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                Used by:
                {f.dependants.map((d) => (
                  <Chip key={d}>{FEATURE_CATALOG[d].name}</Chip>
                ))}
              </span>
            )}
          </Cluster>
        )}
        {offDeps.length > 0 && f.status !== 'off' && (
          <p className="text-small text-warning">
            Unavailable to teachers until {names(offDeps)} {offDeps.length === 1 ? 'is' : 'are'} switched on.
          </p>
        )}
        <Cluster gap="sm" justify="between" align="center">
          <span className="text-small text-ink-3">
            {f.status === 'beta' ? (
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical aria-hidden className="size-4" />
                Beta for {formatCount(f.betaUserIds.length)} teacher{f.betaUserIds.length === 1 ? '' : 's'}{' '}
                and {formatCount(f.betaOrgIds.length)} workspace{f.betaOrgIds.length === 1 ? '' : 's'}
              </span>
            ) : f.note ? (
              <span>Note: {f.note}</span>
            ) : null}
          </span>
          <Cluster gap="sm">
            <NoteEditor feature={f} />
            <BetaEditor feature={f} candidates={candidates} />
          </Cluster>
        </Cluster>
      </CardBody>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        tone={pending?.to === 'off' ? 'danger' : 'default'}
        title={pending ? `Turn ${f.name} ${STATUS_WORD[pending.to].toLowerCase()}?` : ''}
        description={
          pending ? (
            <span className="flex flex-col gap-2" data-testid="impact">
              {impactText(f, pending.impact).map((p) => (
                <span key={p}>{p}</span>
              ))}
            </span>
          ) : undefined
        }
        confirmLabel={pending ? `Turn ${STATUS_WORD[pending.to].toLowerCase()}` : 'Confirm'}
        onConfirm={async () => {
          if (!pending) return;
          const res = await setStatus.execute({ key: f.key, status: pending.to });
          if (!res.ok) throw new Error(res.error.message);
          setPending(null);
        }}
      />
    </Card>
  );
}

function Metric({ label, info, value }: { label: string; info: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="inline-flex items-center gap-1 text-caption text-ink-3">
        {label}
        <InfoTip label={`About ${label}`}>{info}</InfoTip>
      </dt>
      <dd className="font-semibold text-ink tabular">{value}</dd>
    </div>
  );
}

function PriceEditor({ feature: f }: { feature: AdminFeatureRow }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<number | null>(paiseToRupees(f.pricePaise));
  const save = useAdminAction(setFeaturePriceAction, {
    quietErrors: true,
    success: `${f.name} price saved`,
    onSuccess: () => setOpen(false),
  });
  const error =
    save.fieldErrors?.priceRupees?.[0] ?? (save.error && !save.fieldErrors ? save.error.message : undefined);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValue(paiseToRupees(f.pricePaise));
          save.reset();
        }
      }}
    >
      <IconButton
        size="sm"
        label={`Edit price of ${f.name}`}
        icon={<Pencil />}
        onClick={() => setOpen(true)}
      />
      <DialogContent size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save.execute({ key: f.key, priceRupees: value ?? Number.NaN });
          }}
        >
          <DialogHeader>
            <DialogTitle>Price of {f.name}</DialogTitle>
            <DialogDescription>
              Monthly price in rupees. Teachers who use it see the new total straight away. Default:{' '}
              {formatINR(f.defaultPricePaise)}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="Monthly price" required error={error}>
              <NumberInput value={value} onValueChange={setValue} min={0} step={1} unit="₹ / month" />
            </Field>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save price
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NoteEditor({ feature: f }: { feature: AdminFeatureRow }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(f.note ?? '');
  const save = useAdminAction(setFeatureNoteAction, {
    success: 'Note saved',
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setNote(f.note ?? '');
      }}
    >
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {f.note ? 'Edit note' : 'Add note'}
      </Button>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Note on {f.name}</DialogTitle>
          <DialogDescription>
            For admins only — the rollout plan, known issues, who asked for it.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Note" error={save.fieldErrors?.note?.[0]}>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} showCount />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => void save.execute({ key: f.key, note })}
          >
            Save note
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BetaEditor({ feature: f, candidates }: { feature: AdminFeatureRow; candidates: BetaCandidates }) {
  const [open, setOpen] = useState(false);
  const [userIds, setUserIds] = useState<string[]>(f.betaUserIds);
  const [orgIds, setOrgIds] = useState<string[]>(f.betaOrgIds);
  const [impact, setImpact] = useState<FeatureImpact | null>(null);
  const preview = useAdminAction(previewFeatureChangeAction, { onSuccess: (d) => setImpact(d) });
  const save = useAdminAction(setFeatureBetaAction, {
    success: `Beta list for ${f.name} saved`,
    onSuccess: () => setOpen(false),
  });
  const teacherOptions = useMemo(
    () => candidates.teachers.map((t) => ({ value: t.id, label: t.name, description: t.email })),
    [candidates.teachers],
  );
  const orgOptions = useMemo(
    () =>
      candidates.orgs.map((o) => ({
        value: o.id,
        label: o.name,
        group: o.type === 'institute' ? 'Institutes' : 'Personal workspaces',
      })),
    [candidates.orgs],
  );
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setUserIds(f.betaUserIds);
          setOrgIds(f.betaOrgIds);
          setImpact(null);
        }
      }}
    >
      <Button size="sm" variant="secondary" iconLeft={<Users />} onClick={() => setOpen(true)}>
        Beta access
      </Button>
      <SheetContent side="right" size="md">
        <SheetHeader>
          <SheetTitle>Beta access to {f.name}</SheetTitle>
          <SheetDescription>
            While the feature is in beta, only these teachers — and every teacher inside these workspaces —
            can use it.
            {f.status !== 'beta' && ' The list only takes effect when the status is Beta.'}
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-5">
          <Field
            label="Teachers"
            hint="Search by name or email."
            info="These teachers get the feature in every workspace they teach in."
          >
            <Combobox
              multiple
              options={teacherOptions}
              value={userIds}
              onValueChange={(v) => {
                setUserIds(v);
                setImpact(null);
              }}
              placeholder="Add teachers"
              searchPlaceholder="Search teachers"
              emptyMessage="No teacher matches"
            />
          </Field>
          <Field
            label="Workspaces"
            info="Every teacher inside these workspaces (institutes or personal workspaces) gets the feature there."
          >
            <Combobox
              multiple
              options={orgOptions}
              value={orgIds}
              onValueChange={(v) => {
                setOrgIds(v);
                setImpact(null);
              }}
              placeholder="Add workspaces"
              searchPlaceholder="Search workspaces"
              emptyMessage="No workspace matches"
            />
          </Field>
          <Card variant="soft" padding="sm">
            <Stack gap="sm">
              <Cluster justify="between" align="center">
                <span className="text-small font-semibold">What changes</span>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={preview.isPending}
                  onClick={() => void preview.execute({ key: f.key, status: 'beta', userIds, orgIds })}
                >
                  Preview impact
                </Button>
              </Cluster>
              {impact ? (
                <ul
                  className="flex list-disc flex-col gap-1 pl-5 text-small text-ink-2"
                  data-testid="beta-impact"
                >
                  {impactText(f, impact).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-small text-ink-3">See who gains or loses access before you save.</p>
              )}
            </Stack>
          </Card>
          <Cluster gap="sm">
            <Badge tone="info">{formatCount(userIds.length)} teachers</Badge>
            <Badge tone="info">{formatCount(orgIds.length)} workspaces</Badge>
          </Cluster>
        </SheetBody>
        <SheetFooter>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => void save.execute({ key: f.key, userIds, orgIds })}
          >
            Save beta list
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
