'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Card, CardBody, Switch } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { FEATURE_CATALOG, FEATURE_CATEGORIES, dependantsOf } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import { setPolicyAction } from '../../actions/institute';

export interface PolicyItem {
  key: FeatureKey;
  offered: boolean;
  allowed: boolean;
  teachersUsing: number;
}

/** Which platform features teachers may use in this institute. Blocking a feature also blocks what depends on it. */
export function PolicyManager({ orgId, items }: { orgId: string; items: PolicyItem[] }) {
  const router = useRouter();
  const [allowed, setAllowed] = useState<Record<string, boolean>>(
    Object.fromEntries(items.map((i) => [i.key, i.allowed])),
  );
  const save = useAction(setPolicyAction, {
    onSuccess: (d) => {
      toast.success(
        `${FEATURE_CATALOG[d.feature].name} ${d.allowed ? 'allowed' : 'blocked'} for teachers here`,
      );
      router.refresh();
    },
    onError: (e, input) => {
      if (!(input instanceof FormData)) setAllowed((p) => ({ ...p, [input.feature]: !input.allowed }));
      toast.error(e.message);
    },
  });
  const blockedBy = (key: FeatureKey): FeatureKey[] =>
    FEATURE_CATALOG[key].dependsOn.filter((d) => allowed[d] === false);

  return (
    <div className="grid gap-6" data-testid="policy-manager">
      {FEATURE_CATEGORIES.map((cat) => {
        const list = items.filter((i) => FEATURE_CATALOG[i.key].category === cat.key);
        if (!list.length) return null;
        return (
          <section key={cat.key} aria-labelledby={`pol-${cat.key}`} className="grid gap-2.5">
            <h2 id={`pol-${cat.key}`} className="eyebrow">
              {cat.label}
            </h2>
            <Card>
              <CardBody className="grid divide-y divide-line p-0">
                {list.map((i) => {
                  const def = FEATURE_CATALOG[i.key];
                  const parents = blockedBy(i.key);
                  const on = allowed[i.key] ?? true;
                  const dependants = dependantsOf(i.key).filter((d) => allowed[d] !== false);
                  return (
                    <div
                      key={i.key}
                      className="flex items-start justify-between gap-4 px-5 py-4 max-sm:px-4"
                      data-feature={i.key}
                    >
                      <div className="grid min-w-0 gap-1">
                        <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                          {def.name}
                          {!i.offered && <Badge tone="neutral">Not offered yet</Badge>}
                          {i.teachersUsing > 0 && (
                            <Badge tone="info" variant="outline">
                              {i.teachersUsing} teacher{i.teachersUsing === 1 ? '' : 's'} picked it
                            </Badge>
                          )}
                        </p>
                        <p className="text-small text-ink-2">{def.description}</p>
                        {parents.length > 0 && on && (
                          <p className="text-caption text-warning">
                            Off anyway because {parents.map((p) => FEATURE_CATALOG[p].name).join(' and ')} is
                            blocked.
                          </p>
                        )}
                        {!on && dependants.length > 0 && (
                          <p className="text-caption text-ink-3">
                            Also turns off {dependants.map((d) => FEATURE_CATALOG[d].name).join(', ')} here.
                          </p>
                        )}
                      </div>
                      <Switch
                        aria-label={`Allow ${def.name}`}
                        checked={on}
                        disabled={!i.offered || save.isPending}
                        onCheckedChange={(v) => {
                          setAllowed((p) => ({ ...p, [i.key]: v }));
                          void save.execute({ orgId, feature: i.key, allowed: v });
                        }}
                      />
                    </div>
                  );
                })}
              </CardBody>
            </Card>
          </section>
        );
      })}
    </div>
  );
}
