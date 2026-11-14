'use client';

import { useMemo, useState } from 'react';
import { FlaskConical, RefreshCw } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { Cluster } from '@/components/ui/cluster';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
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
import { NumberInput } from '@/components/ui/number-input';
import { ProgressBar } from '@/components/ui/progress-bar';
import { Stack } from '@/components/ui/stack';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  refreshModelListAction,
  setTeacherBudgetAction,
  setTierActiveAction,
  testModelAction,
  updateAiBudgetAction,
  updateTierAction,
} from '../actions';
import { AI_TASK_KIND_LABELS, AI_TASK_KINDS_LIST, MICRO_USD, type AdminAiTaskKind } from '../constants';
import { formatCount, formatPerMillion, formatUsd } from '../format';
import type { AdminTierRow, BudgetState, TeacherBudgetRow } from '../server/ai';
import type { ModelInfo } from '../server/models';
import { useAdminAction } from './use-admin-action';

function contextLabel(n: number | null) {
  if (!n) return 'context unknown';
  return n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M context`
    : `${Math.round(n / 1000)}K context`;
}

function modelOptions(models: ModelInfo[], extra: string[]): ComboboxOption[] {
  const ids = new Set(models.map((m) => m.id));
  return [
    ...models.map((m) => ({
      value: m.id,
      label: m.id,
      description: `${m.name} · ${contextLabel(m.contextLength)} · ${formatPerMillion(m.promptPrice)} in / ${formatPerMillion(m.completionPrice)} out per 1M`,
      group: m.id.split('/')[0],
    })),
    ...extra
      .filter((id) => !ids.has(id))
      .map((id) => ({ value: id, label: id, description: 'Not in the current model list', group: 'Other' })),
  ];
}

export function ModelCatalogBar({
  source,
  fetchedAt,
  error,
  count,
}: {
  source: 'openrouter' | 'cache' | 'builtin';
  fetchedAt: string | null;
  error: string | null;
  count: number;
}) {
  const refresh = useAdminAction(refreshModelListAction, {
    success: (d) => (d.error ? d.error : `Loaded ${formatCount(d.count)} models from OpenRouter`),
  });
  return (
    <Stack gap="sm">
      {error && (
        <Alert tone="warning" title="Live model list unavailable">
          {error}
        </Alert>
      )}
      <Cluster justify="between" align="center" className="text-small text-ink-2">
        <span>
          {formatCount(count)} models ·{' '}
          {source === 'builtin'
            ? 'built-in list (the AI provider is not OpenRouter, or the live list hasn’t loaded)'
            : `from OpenRouter${fetchedAt ? `, loaded ${new Date(fetchedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}`}
        </span>
        <Button
          size="sm"
          variant="secondary"
          iconLeft={<RefreshCw />}
          loading={refresh.isPending}
          onClick={() => void refresh.execute({})}
        >
          Load live list
        </Button>
      </Cluster>
    </Stack>
  );
}

export function TierCard({
  tier,
  models,
  activeCount,
}: {
  tier: AdminTierRow;
  models: ModelInfo[];
  activeCount: number;
}) {
  const [label, setLabel] = useState(tier.label);
  const [description, setDescription] = useState(tier.description);
  const [picked, setPicked] = useState<Record<AdminAiTaskKind, string>>(tier.models);
  const [testing, setTesting] = useState<string | null>(null);
  const options = useMemo(() => modelOptions(models, Object.values(tier.models)), [models, tier.models]);
  const byId = useMemo(() => new Map(models.map((m) => [m.id, m])), [models]);
  const save = useAdminAction(updateTierAction, { quietErrors: true, success: `${tier.label} tier saved` });
  const toggle = useAdminAction(setTierActiveAction, {
    success: (d) =>
      d.active ? `${tier.label} is available to teachers` : `${tier.label} is hidden from teachers`,
  });
  const dirty =
    label !== tier.label ||
    description !== tier.description ||
    AI_TASK_KINDS_LIST.some((k) => picked[k] !== tier.models[k]);
  const fe = save.fieldErrors;

  return (
    <Card data-testid={`tier-${tier.key}`}>
      <CardHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {tier.label}
            {!tier.active && <Badge tone="neutral">Hidden</Badge>}
            {tier.customised && <Badge tone="info">Customised</Badge>}
          </span>
        }
        description={tier.description}
        actions={
          <Switch
            label="Available"
            labelPosition="start"
            checked={tier.active}
            disabled={toggle.isPending || (tier.active && activeCount <= 1)}
            onCheckedChange={(v) => void toggle.execute({ key: tier.key, active: v })}
            aria-label={`${tier.label} available to teachers`}
          />
        }
      />
      <CardBody className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Name" error={fe?.label?.[0]}>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Description" optional error={fe?.description?.[0]}>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
          </Field>
        </div>
        {AI_TASK_KINDS_LIST.map((kind) => {
          const m = byId.get(picked[kind]);
          return (
            <Field
              key={kind}
              label={AI_TASK_KIND_LABELS[kind].label}
              info={AI_TASK_KIND_LABELS[kind].info}
              error={fe?.[`models.${kind}`]?.[0]}
              hint={
                m
                  ? `${contextLabel(m.contextLength)} · ${formatPerMillion(m.promptPrice)} per 1M input tokens, ${formatPerMillion(m.completionPrice)} per 1M output tokens`
                  : 'Price unknown for this model'
              }
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <Combobox
                  className="min-w-0 flex-1"
                  options={options}
                  value={picked[kind]}
                  clearable={false}
                  onValueChange={(v) => v && setPicked((p) => ({ ...p, [kind]: v }))}
                  placeholder="Choose a model"
                  searchPlaceholder="Search models (e.g. claude, gemini)"
                  emptyMessage="No model matches"
                />
                <Button variant="ghost" iconLeft={<FlaskConical />} onClick={() => setTesting(picked[kind])}>
                  Test
                </Button>
              </div>
            </Field>
          );
        })}
        {save.error && !fe && (
          <p role="alert" className="text-small text-danger">
            {save.error.message}
          </p>
        )}
      </CardBody>
      <CardFooter>
        <Button
          variant="ghost"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setLabel(tier.label);
            setDescription(tier.description);
            setPicked(tier.models);
          }}
        >
          Undo changes
        </Button>
        <Button
          variant="primary"
          disabled={!dirty}
          loading={save.isPending}
          onClick={() => void save.execute({ key: tier.key, label, description, models: picked })}
        >
          Save {tier.label} tier
        </Button>
      </CardFooter>
      <TestModelDialog model={testing} onClose={() => setTesting(null)} />
    </Card>
  );
}

function TestModelDialog({ model, onClose }: { model: string | null; onClose: () => void }) {
  const [prompt, setPrompt] = useState(
    'Explain Dijkstra’s algorithm to a class 11 student in three sentences.',
  );
  const run = useAdminAction(testModelAction, { quietErrors: true });
  return (
    <Dialog
      open={model !== null}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          run.reset();
        }
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Test {model}</DialogTitle>
          <DialogDescription>
            Sends one prompt through the platform AI gateway. It is metered like any other call (feature
            “platform”).
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <Field label="Prompt" error={run.fieldErrors?.prompt?.[0]}>
            <Textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              maxLength={2000}
              minRows={3}
            />
          </Field>
          {run.error && !run.fieldErrors && (
            <Alert tone="danger" title="The model didn’t answer">
              {run.error.message}
            </Alert>
          )}
          {run.data && (
            <Card variant="soft" padding="sm" data-testid="model-test-result">
              <Stack gap="sm">
                <p className="whitespace-pre-wrap text-small">{run.data.text || '(empty reply)'}</p>
                <Cluster gap="sm">
                  <Badge tone="neutral">{run.data.model}</Badge>
                  <Badge tone="neutral">{formatCount(run.data.totalTokens)} tokens</Badge>
                  <Badge tone="neutral">{formatUsd(run.data.costMicroUsd)}</Badge>
                  <Badge tone="neutral">{formatCount(run.data.latencyMs)} ms</Badge>
                </Cluster>
              </Stack>
            </Card>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Close</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={run.isPending}
            onClick={() => model && void run.execute({ model, prompt })}
          >
            Send test prompt
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BudgetSettingsCard({
  defaultMicroUsd,
  warnPct,
}: {
  defaultMicroUsd: number;
  warnPct: number;
}) {
  const [cap, setCap] = useState<number | null>(defaultMicroUsd / MICRO_USD);
  const [warn, setWarn] = useState<number | null>(warnPct);
  const save = useAdminAction(updateAiBudgetAction, { quietErrors: true, success: 'AI budget saved' });
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save.execute({ defaultUsd: cap ?? Number.NaN, warnPct: warn ?? Number.NaN });
        }}
      >
        <CardHeader
          title="Monthly AI budget per teacher"
          info="What each teacher’s AI calls may cost per calendar month (India time). At the warning level they are flagged here; at 100% AI features stop for them with “You’ve reached the limit for your plan” until next month."
        />
        <CardBody className="flex flex-col gap-4">
          <Field
            label="Default cap"
            hint="In US dollars. 0 means no cap."
            error={save.fieldErrors?.defaultUsd?.[0]}
          >
            <NumberInput
              value={cap}
              onValueChange={setCap}
              min={0}
              step={1}
              precision={2}
              unit="USD / month"
            />
          </Field>
          <Field label="Warn at" hint="Share of the cap." error={save.fieldErrors?.warnPct?.[0]}>
            <NumberInput value={warn} onValueChange={setWarn} min={1} max={100} step={5} unit="%" />
          </Field>
          {save.error && !save.fieldErrors && (
            <p role="alert" className="text-small text-danger">
              {save.error.message}
            </p>
          )}
        </CardBody>
        <CardFooter>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Save AI budget
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const STATE_LABEL: Record<
  BudgetState,
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }
> = {
  no_cap: { label: 'No cap', tone: 'neutral' },
  ok: { label: 'Within budget', tone: 'success' },
  warning: { label: 'Close to cap', tone: 'warning' },
  over: { label: 'Over cap — AI paused', tone: 'danger' },
};

export function TeacherBudgetsCard({
  rows,
  teachers,
}: {
  rows: TeacherBudgetRow[];
  teachers: { id: string; name: string; email: string }[];
}) {
  const [editing, setEditing] = useState<{
    userId: string;
    name: string;
    usd: number | null;
    overridden: boolean;
  } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Card id="budgets">
      <CardHeader
        title="AI spend by teacher this month"
        info="OpenRouter cost of AI calls attributed to each teacher since the 1st (India time), against their cap. Set a different cap for one teacher with “Set cap”."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Combobox
              aria-label="Choose a teacher to set a cap for"
              className="sm:w-64"
              options={teachers.map((t) => ({ value: t.id, label: t.name, description: t.email }))}
              value={pick}
              onValueChange={setPick}
              placeholder="Choose a teacher"
              searchPlaceholder="Search teachers"
            />
            <Button
              disabled={!pick}
              onClick={() => {
                const t = teachers.find((x) => x.id === pick);
                const row = rows.find((r) => r.userId === pick);
                if (t)
                  setEditing({
                    userId: t.id,
                    name: t.name,
                    usd: row?.overridden ? row.capMicroUsd / MICRO_USD : null,
                    overridden: Boolean(row?.overridden),
                  });
              }}
            >
              Set cap
            </Button>
          </div>
        }
      />
      <CardBody>
        <DataTable
          data={rows}
          getRowId={(r) => r.userId}
          getRowLabel={(r) => r.name}
          caption="AI spend by teacher this month"
          captionHidden
          rowActions={(r) => [
            {
              label: 'Set cap',
              onSelect: () =>
                setEditing({
                  userId: r.userId,
                  name: r.name,
                  usd: r.overridden ? r.capMicroUsd / MICRO_USD : null,
                  overridden: r.overridden,
                }),
            },
          ]}
          columns={[
            {
              id: 'name',
              header: 'Teacher',
              cell: (r) => (
                <span className="flex flex-col">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-caption text-ink-3">{r.email}</span>
                </span>
              ),
              sortValue: (r) => r.name,
            },
            {
              id: 'spent',
              header: 'Spent',
              align: 'right',
              cell: (r) => formatUsd(r.spentMicroUsd),
              sortValue: (r) => r.spentMicroUsd,
            },
            {
              id: 'cap',
              header: 'Cap',
              align: 'right',
              cell: (r) => (
                <span>
                  {r.capMicroUsd > 0 ? formatUsd(r.capMicroUsd) : 'No cap'}
                  {r.overridden && (
                    <span className="block text-caption text-ink-3">Set for this teacher</span>
                  )}
                </span>
              ),
              sortValue: (r) => r.capMicroUsd,
            },
            {
              id: 'state',
              header: 'Status',
              cell: (r) =>
                r.capMicroUsd > 0 ? (
                  <ProgressBar
                    label={STATE_LABEL[r.state].label}
                    value={Math.min(100, Math.round((r.spentMicroUsd / r.capMicroUsd) * 100))}
                    tone={STATE_LABEL[r.state].tone === 'neutral' ? 'accent' : STATE_LABEL[r.state].tone}
                    showValue
                    size="sm"
                  />
                ) : (
                  <Badge tone="neutral">No cap</Badge>
                ),
              sortValue: (r) => (r.capMicroUsd > 0 ? r.spentMicroUsd / r.capMicroUsd : -1),
            },
          ]}
          defaultSort={{ columnId: 'state', direction: 'desc' }}
          emptyState={
            <EmptyState
              title="No AI spend this month"
              description="Teachers appear here after their first AI call this month."
              size="compact"
            />
          }
        />
      </CardBody>
      <BudgetOverrideDialog editing={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

function BudgetOverrideDialog({
  editing,
  onClose,
}: {
  editing: { userId: string; name: string; usd: number | null; overridden: boolean } | null;
  onClose: () => void;
}) {
  const [usd, setUsd] = useState<number | null>(null);
  const save = useAdminAction(setTeacherBudgetAction, {
    quietErrors: true,
    success: (_, i) =>
      i.usd === null
        ? `${editing?.name ?? 'Teacher'} uses the default cap again`
        : `Cap saved for ${editing?.name ?? 'teacher'}`,
    onSuccess: onClose,
  });
  return (
    <Dialog
      open={editing !== null}
      onOpenChange={(o) => {
        if (!o) onClose();
        else setUsd(editing?.usd ?? null);
      }}
    >
      <DialogContent size="sm" onOpenAutoFocus={() => setUsd(editing?.usd ?? null)}>
        <DialogHeader>
          <DialogTitle>AI cap for {editing?.name}</DialogTitle>
          <DialogDescription>
            Overrides the default monthly cap for this teacher only. 0 means no cap.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field
            label="Monthly cap"
            hint="In US dollars."
            error={
              save.fieldErrors?.usd?.[0] ?? (save.error && !save.fieldErrors ? save.error.message : undefined)
            }
          >
            <NumberInput
              value={usd}
              onValueChange={setUsd}
              min={0}
              step={1}
              precision={2}
              unit="USD / month"
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          {editing?.overridden && (
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={() => editing && void save.execute({ userId: editing.userId, usd: null })}
            >
              Use the default cap
            </Button>
          )}
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={usd === null}
            onClick={() => editing && usd !== null && void save.execute({ userId: editing.userId, usd })}
          >
            Save cap
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
