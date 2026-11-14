'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/card';
import { CheckboxCard } from '@/components/ui/checkbox';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { NumberInput } from '@/components/ui/number-input';
import { SearchInput } from '@/components/ui/search-input';
import { Stack } from '@/components/ui/stack';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { priceFor, type PricingSettings } from '@/lib/billing/pricing';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey, type FeatureStatus } from '@/lib/features/keys';
import { formatINR, paiseToRupees } from '@/lib/money';
import { setFeaturePricesAction, updatePricingSettingsAction } from '../actions';
import { formatCount } from '../format';
import type { TeacherRevenueRow } from '../server/pricing';
import { UrlPagination, useUrlState } from './url-state';
import { useAdminAction } from './use-admin-action';

export function PricingSettingsCard({
  baseFeePaise,
  taxRateBps,
}: {
  baseFeePaise: number;
  taxRateBps: number;
}) {
  const [base, setBase] = useState<number | null>(paiseToRupees(baseFeePaise));
  const [tax, setTax] = useState<number | null>(taxRateBps / 100);
  const save = useAdminAction(updatePricingSettingsAction, { quietErrors: true, success: 'Pricing saved' });
  const fe = save.fieldErrors;
  const dirty = base !== paiseToRupees(baseFeePaise) || tax !== taxRateBps / 100;
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save.execute({ baseFeeRupees: base ?? Number.NaN, taxRatePct: tax ?? Number.NaN });
        }}
      >
        <CardHeader
          title="Base fee and tax"
          info="Every teacher pays the base fee each month, plus the price of each feature they choose."
        />
        <CardBody className="flex flex-col gap-4">
          <Field
            label="Base platform fee"
            required
            hint="Per teacher, per month, in rupees."
            error={fe?.baseFeeRupees?.[0]}
          >
            <NumberInput value={base} onValueChange={setBase} min={0} step={1} unit="₹ / month" />
          </Field>
          <Field
            label="Tax (GST)"
            hint="0% means prices already include tax."
            info="Added on top of base fee + features in every price teachers see."
            error={fe?.taxRatePct?.[0]}
          >
            <NumberInput
              value={tax}
              onValueChange={setTax}
              min={0}
              max={100}
              step={0.5}
              precision={2}
              unit="%"
            />
          </Field>
          {save.error && !fe && (
            <p className="text-small text-danger" role="alert">
              {save.error.message}
            </p>
          )}
        </CardBody>
        <CardFooter>
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty}>
            Save base fee and tax
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export interface PriceRow {
  key: FeatureKey;
  status: FeatureStatus;
  pricePaise: number;
  defaultPricePaise: number;
  adopters: number;
}

export function FeaturePriceTable({ rows }: { rows: PriceRow[] }) {
  const initial = useMemo(
    () => Object.fromEntries(rows.map((r) => [r.key, paiseToRupees(r.pricePaise)])),
    [rows],
  );
  const [values, setValues] = useState<Record<string, number | null>>(initial);
  const changed = rows.filter((r) => values[r.key] !== paiseToRupees(r.pricePaise));
  const save = useAdminAction(setFeaturePricesAction, {
    quietErrors: false,
    success: (d) => `${formatCount(d.changed)} price${d.changed === 1 ? '' : 's'} saved`,
  });
  return (
    <Card>
      <CardHeader
        title="Feature prices"
        description="Monthly price per feature. Changes apply to every teacher’s next bill and show in their settings straight away."
        info="Revenue impact = price change × teachers who selected the feature (adopters)."
      />
      <CardBody>
        <TableContainer stickyFirstColumn>
          <Table className="min-w-[620px]">
            <TableHeader>
              <TableRow>
                <TableHead>Feature</TableHead>
                <TableHead>Status</TableHead>
                <TableHead align="right">Adopters</TableHead>
                <TableHead align="right">Price (₹ / month)</TableHead>
                <TableHead align="right">Monthly impact</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const v = values[r.key];
                const diffPaise = v === null || v === undefined ? 0 : Math.round(v * 100) - r.pricePaise;
                return (
                  <TableRow key={r.key}>
                    <TableCell>
                      <span className="font-semibold">{FEATURE_CATALOG[r.key].name}</span>
                      <span className="block text-caption text-ink-3">
                        Default {formatINR(r.defaultPricePaise)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.status} map={{ beta: { label: 'Beta', tone: 'info' } }} />
                    </TableCell>
                    <TableCell numeric>{formatCount(r.adopters)}</TableCell>
                    <TableCell align="right">
                      <NumberInput
                        aria-label={`Price of ${FEATURE_CATALOG[r.key].name}`}
                        className="ml-auto w-36"
                        value={v ?? null}
                        onValueChange={(n) => setValues((s) => ({ ...s, [r.key]: n }))}
                        min={0}
                        step={1}
                        size="sm"
                      />
                    </TableCell>
                    <TableCell
                      numeric
                      className={
                        diffPaise > 0 ? 'text-success' : diffPaise < 0 ? 'text-danger' : 'text-ink-3'
                      }
                    >
                      {diffPaise === 0
                        ? '—'
                        : `${diffPaise > 0 ? '+' : '−'}${formatINR(Math.abs(diffPaise) * r.adopters)}`}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </CardBody>
      <CardFooter>
        <Button
          variant="ghost"
          disabled={!changed.length || save.isPending}
          onClick={() => setValues(initial)}
        >
          Undo changes
        </Button>
        <Button
          variant="primary"
          loading={save.isPending}
          disabled={!changed.length}
          onClick={() =>
            void save.execute({
              prices: changed.map((r) => ({ key: r.key, priceRupees: values[r.key] ?? Number.NaN })),
            })
          }
        >
          {changed.length ? `Save ${changed.length} price${changed.length === 1 ? '' : 's'}` : 'Save prices'}
        </Button>
      </CardFooter>
    </Card>
  );
}

const SAMPLE: FeatureKey[] = [
  'scheduling',
  'recording',
  'summaries',
  'quizzes',
  'content_library',
  'student_portal',
];

/** What a sample selection costs with the current prices (same engine teachers see). */
export function SampleCostCard({ settings }: { settings: PricingSettings }) {
  const [selected, setSelected] = useState<FeatureKey[]>(SAMPLE);
  const breakdown = priceFor(selected, settings);
  const toggle = (k: FeatureKey, on: boolean) =>
    setSelected((s) => (on ? [...new Set([...s, k])] : s.filter((x) => x !== k)));
  return (
    <Card>
      <CardHeader
        title="Try a selection"
        description="Pick features to see what a teacher would pay. Dependencies are added automatically."
        info="Uses the saved prices, base fee and tax — the same calculation teachers see when they choose features."
      />
      <CardBody className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {FEATURE_KEYS.map((k) => (
            <CheckboxCard
              key={k}
              label={FEATURE_CATALOG[k].name}
              description={formatINR(settings.prices[k] ?? FEATURE_CATALOG[k].defaultPricePaise) + '/mo'}
              checked={selected.includes(k)}
              onCheckedChange={(v) => toggle(k, v === true)}
            />
          ))}
        </div>
        <div className="rounded-md bg-surface-2 p-4" aria-live="polite">
          <Stack gap="xs" className="text-small">
            <Line label="Base fee" value={formatINR(breakdown.basePaise)} />
            {breakdown.lines.map((l) => (
              <Line
                key={l.key}
                label={`${l.name}${l.autoAdded ? ' (needed by another feature)' : ''}`}
                value={formatINR(l.pricePaise)}
              />
            ))}
            {breakdown.taxPaise > 0 && (
              <Line label={`Tax (${breakdown.taxRateBps / 100}%)`} value={formatINR(breakdown.taxPaise)} />
            )}
            <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2">
              <span className="font-semibold">Total per month</span>
              <span className="font-display text-h3 font-bold tabular" data-testid="sample-total">
                {formatINR(breakdown.totalPaise)}
              </span>
            </div>
          </Stack>
        </div>
      </CardBody>
    </Card>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

export function RevenueTable({
  rows,
  page,
  pageCount,
  total,
}: {
  rows: TeacherRevenueRow[];
  page: number;
  pageCount: number;
  total: number;
}) {
  const router = useRouter();
  const url = useUrlState();
  return (
    <Card>
      <CardHeader
        title="Revenue by teacher"
        description={`${formatCount(total)} active teacher${total === 1 ? '' : 's'}, highest first.`}
        info="Monthly price per teacher: base fee + selected features that aren’t switched off + tax. Projected — no payments are collected yet."
        actions={
          <SearchInput
            label="Search teachers"
            placeholder="Search teachers"
            defaultValue={url.get('q')}
            debounceMs={300}
            onValueChange={(v) => url.set({ q: v || null })}
          />
        }
      />
      <CardBody className="flex flex-col gap-3">
        <DataTable
          data={rows}
          getRowId={(r) => r.userId}
          getRowLabel={(r) => r.name}
          caption="Projected monthly revenue by teacher"
          captionHidden
          onRowClick={(r) => router.push(`/admin/usage/${r.userId}`)}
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
            },
            { id: 'features', header: 'Paid features', align: 'right', cell: (r) => formatCount(r.features) },
            {
              id: 'featuresPaise',
              header: 'Features',
              align: 'right',
              cell: (r) => formatINR(r.featuresPaise),
            },
            {
              id: 'total',
              header: 'Monthly price',
              align: 'right',
              cell: (r) => <span className="font-semibold tabular">{formatINR(r.totalPaise)}</span>,
            },
          ]}
          emptyState={
            <EmptyState
              title="No teachers found"
              description={
                url.get('q') ? 'Try a different name or email.' : 'Teachers appear here once they sign up.'
              }
              size="compact"
            />
          }
        />
        <UrlPagination page={page} pageCount={pageCount} label="Revenue pages" />
      </CardBody>
    </Card>
  );
}
