'use client';

import { useMemo, useState } from 'react';
import { Check, GraduationCap, Info, Lock, Sparkles } from 'lucide-react';
import { Badge, Card, CardBody, CardHeader, Checkbox, InfoTip, Link, Separator } from '@/components/ui';
import { cn } from '@/components/ui/cn';
import { priceFor, SHOW_PRICES, starterPack, type PricingSettings } from '@/lib/billing/pricing';
import { FEATURE_CATALOG, FEATURE_CATEGORIES, needsOwnAi, withDependencies } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { dependantsToDeselect } from '@/lib/features/resolve';
import { formatINR, formatMonthly } from '@/lib/money';
import type { FeaturePickerData } from '../../server/account';

export interface PickerState {
  selection: FeatureKey[];
  /** Last automatic change, explained under the card ("Also turned on: …"). */
  note: { key: FeatureKey; text: string } | null;
}

const REASON_COPY: Record<string, string> = {
  institute_blocked: 'Your institute doesn’t allow this one here.',
  dependency_unavailable: 'Needs a feature that isn’t available to you yet.',
};

function names(keys: readonly FeatureKey[]): string {
  const list = keys.map((k) => FEATURE_CATALOG[k].name);
  return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** Features the teacher can see: platform-enabled ones, and locked ones (blocked by the institute, needs AI). */
export function visibleFeatures(data: FeaturePickerData): FeatureKey[] {
  return FEATURE_KEYS.filter((k) => {
    const s = data.resolution.states[k];
    return s.available || s.reason === 'institute_blocked' || s.reason === 'dependency_unavailable' || needsOwnAi(k, s.reason);
  });
}

/** The free starter pack this teacher can turn on. */
export function starterPackOf(data: FeaturePickerData): FeatureKey[] {
  return starterPack(data.resolution.available, pricingOf(data));
}

/** `suggest`: ticked at first when the teacher has nothing saved yet (the free starter pack in onboarding). */
export function usePickerState(data: FeaturePickerData, suggest?: readonly FeatureKey[]) {
  const initial = useMemo(
    () => data.selection.filter((k) => data.resolution.states[k].available),
    [data.selection, data.resolution.states],
  );
  const [state, setState] = useState<PickerState>({
    selection: initial.length === 0 && suggest ? [...suggest] : initial,
    note: null,
  });
  const select = (keys: readonly FeatureKey[]) => setState({ selection: [...keys], note: null });
  const toggle = (key: FeatureKey, on: boolean) => {
    setState((prev) => {
      const current = new Set(prev.selection);
      if (on) {
        const withDeps = withDependencies([...current, key]).filter(
          (k) => data.resolution.states[k].available,
        );
        const added = withDeps.filter((k) => !current.has(k) && k !== key);
        return {
          selection: withDeps,
          note: added.length
            ? { key, text: `Also turned on ${names(added)}, which ${FEATURE_CATALOG[key].name} needs.` }
            : null,
        };
      }
      const dependants = dependantsToDeselect(key, current);
      const next = [...current].filter((k) => k !== key && !dependants.includes(k));
      return {
        selection: next,
        note: dependants.length
          ? {
              key,
              text: `Also turned off ${names(dependants)}, which need${dependants.length === 1 ? 's' : ''} it.`,
            }
          : null,
      };
    });
  };
  const reset = () => setState({ selection: initial, note: null });
  return { state, toggle, select, reset, initial };
}

export function pricingOf(data: FeaturePickerData): PricingSettings {
  return {
    currency: 'INR',
    baseFeePaise: data.baseFeePaise,
    taxRateBps: data.taxRateBps,
    prices: data.prices,
  };
}

export interface FeaturePickerProps {
  data: FeaturePickerData;
  state: PickerState;
  onToggle: (key: FeatureKey, on: boolean) => void;
  disabled?: boolean;
  /** Two cards per row on wide screens (settings); one per row in onboarding. */
  twoColumn?: boolean;
}

/** "Choose your features": cards by category, price per month, what students get, dependency notes. */
export function FeaturePicker({ data, state, onToggle, disabled, twoColumn = false }: FeaturePickerProps) {
  const visible = visibleFeatures(data);
  const settings = pricingOf(data);
  const selected = new Set(state.selection);
  return (
    <div className="grid gap-6" data-testid="feature-picker">
      {FEATURE_CATEGORIES.map((cat) => {
        const keys = visible.filter((k) => FEATURE_CATALOG[k].category === cat.key);
        if (!keys.length) return null;
        return (
          <section key={cat.key} aria-labelledby={`cat-${cat.key}`} className="grid gap-2.5">
            <h2 id={`cat-${cat.key}`} className="eyebrow">
              {cat.label}
            </h2>
            <div className={cn('grid gap-2.5', twoColumn && 'xl:grid-cols-2')}>
              {keys.map((key) => {
                const def = FEATURE_CATALOG[key];
                const st = data.resolution.states[key];
                const locked = !st.available;
                const needsAi = needsOwnAi(key, st.reason);
                const on = selected.has(key);
                const price = settings.prices[key] ?? def.defaultPricePaise;
                const id = `feature-${key}`;
                return (
                  <div
                    key={key}
                    data-feature={key}
                    className={cn(
                      'grid gap-2 rounded-md border border-line bg-surface p-3.5 transition-colors',
                      on && 'border-accent bg-accent-soft',
                      locked && 'opacity-70',
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-6 items-center">
                        <Checkbox
                          id={id}
                          checked={on}
                          disabled={disabled || locked}
                          onCheckedChange={(v) => onToggle(key, v === true)}
                          aria-describedby={`${id}-desc`}
                        />
                      </span>
                      <label
                        htmlFor={id}
                        className={cn('grid min-w-0 flex-1 gap-0.5', !locked && 'cursor-pointer')}
                      >
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <span className="font-semibold text-ink">{def.name}</span>
                          {needsAi ? (
                            <Badge icon={<Lock aria-hidden />}>Needs AI</Badge>
                          ) : (
                            SHOW_PRICES && (
                              <span className="text-small text-ink-2 tabular">
                                {price === 0 ? 'Free' : formatMonthly(price)}
                              </span>
                            )
                          )}
                        </span>
                        <span id={`${id}-desc`} className="text-small text-ink-2">
                          {def.description}
                        </span>
                      </label>
                    </div>
                    <div className="grid gap-1.5 pl-[30px] text-caption text-ink-3">
                      {def.studentBenefit && (
                        <span className="flex items-start gap-1.5">
                          <GraduationCap aria-hidden className="mt-px size-3.5 shrink-0" />
                          <span>
                            <span className="font-semibold text-ink-2">Students get:</span>{' '}
                            {def.studentBenefit}
                          </span>
                        </span>
                      )}
                      {def.dependsOn.length > 0 && !needsAi && (
                        <span className="flex items-start gap-1.5">
                          <Info aria-hidden className="mt-px size-3.5 shrink-0" />
                          <span>Needs {names(def.dependsOn)} (turned on with it)</span>
                        </span>
                      )}
                      {needsAi && (
                        <span className="flex items-start gap-1.5">
                          <Sparkles aria-hidden className="mt-px size-3.5 shrink-0" />
                          <span>
                            <Link href="/teach/settings?section=ai">Set up AI</Link> to use this. There is a free way.
                          </span>
                        </span>
                      )}
                      {locked && !needsAi && (
                        <span className="flex items-start gap-1.5 text-warning">
                          <Lock aria-hidden className="mt-px size-3.5 shrink-0" />
                          <span>{REASON_COPY[st.reason ?? ''] ?? 'Not available right now.'}</span>
                        </span>
                      )}
                      {state.note?.key === key && (
                        <span role="status" className="flex items-start gap-1.5 text-accent-ink">
                          <Check aria-hidden className="mt-px size-3.5 shrink-0" />
                          <span>{state.note.text}</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** What is switched on, without prices (`SHOW_PRICES` off). */
function SelectionSummary({
  selection,
  footer,
  sticky,
}: {
  selection: readonly FeatureKey[];
  footer?: React.ReactNode;
  sticky: boolean;
}) {
  return (
    <Card className={cn(sticky && 'lg:sticky lg:top-20')} data-testid="selection-summary">
      <CardHeader title="Your features" info="You can turn features on or off any time in Settings → Features." />
      <CardBody className="grid gap-3">
        <p className="font-display text-h2 tabular" aria-live="polite" data-testid="selection-count">
          {selection.length} turned on
        </p>
        {selection.length > 0 && (
          <ul className="grid max-h-72 gap-1 overflow-y-auto text-small text-ink-2">
            {FEATURE_KEYS.filter((k) => selection.includes(k)).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <Check aria-hidden className="size-4 shrink-0 text-success" />
                {FEATURE_CATALOG[k].name}
              </li>
            ))}
          </ul>
        )}
        {footer}
      </CardBody>
    </Card>
  );
}

/** Live monthly total for the current selection (dependencies included). */
export function PriceSummary({
  data,
  selection,
  footer,
  sticky = true,
}: {
  data: FeaturePickerData;
  selection: readonly FeatureKey[];
  footer?: React.ReactNode;
  sticky?: boolean;
}) {
  if (!SHOW_PRICES) return <SelectionSummary selection={selection} footer={footer} sticky={sticky} />;
  const breakdown = priceFor(selection, pricingOf(data));
  return (
    <Card className={cn(sticky && 'lg:sticky lg:top-20')} data-testid="price-summary">
      <CardHeader
        title="Your monthly price"
        info="Free features cost nothing. The base fee is added when you pick a paid feature. You can change features any time; the new price applies from your next bill."
      />
      <CardBody className="grid gap-3">
        <p className="font-display text-display tabular" aria-live="polite" data-testid="monthly-total">
          {formatINR(breakdown.totalPaise)}
          <span className="ml-1 text-body font-normal text-ink-3">/month</span>
        </p>
        <dl className="grid gap-1.5 text-small">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">Base fee</dt>
            <dd className="tabular">{formatINR(breakdown.basePaise)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">
              {breakdown.lines.length} feature{breakdown.lines.length === 1 ? '' : 's'}
            </dt>
            <dd className="tabular">{formatINR(breakdown.featuresPaise)}</dd>
          </div>
          {breakdown.taxRateBps > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-ink-2">Tax ({breakdown.taxRateBps / 100}%)</dt>
              <dd className="tabular">{formatINR(breakdown.taxPaise)}</dd>
            </div>
          )}
        </dl>
        {breakdown.lines.length > 0 && (
          <>
            <Separator />
            <ul className="grid max-h-56 gap-1 overflow-y-auto text-caption text-ink-2">
              {breakdown.lines.map((l) => (
                <li key={l.key} className="flex justify-between gap-3">
                  <span>{l.name}</span>
                  <span className="tabular">{formatINR(l.pricePaise)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="flex items-center gap-1.5 text-caption text-ink-3">
          {breakdown.taxRateBps === 0 ? 'Prices include tax.' : 'Tax is added to the total.'}
          <InfoTip label="About billing">
            Debrief doesn’t charge you yet. This shows what your plan will cost.
          </InfoTip>
        </p>
        {studentCount(selection) > 0 && (
          <Badge tone="info" icon={<GraduationCap />}>
            {studentCount(selection)} feature{studentCount(selection) === 1 ? '' : 's'} for your students
          </Badge>
        )}
        {footer}
      </CardBody>
    </Card>
  );
}

function studentCount(selection: readonly FeatureKey[]) {
  return selection.filter((k) => FEATURE_CATALOG[k].studentFacing).length;
}
