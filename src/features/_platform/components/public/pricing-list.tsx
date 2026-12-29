import 'server-only';
import NextLink from 'next/link';
import { connection } from 'next/server';
import { GraduationCap } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState } from '@/components/ui';
import { loadPricingSettings, priceOf } from '@/lib/billing';
import { loadPlatformFeatures } from '@/lib/features';
import { FEATURE_CATALOG, FEATURE_CATEGORIES } from '@/lib/features/catalog';
import { FEATURE_KEYS } from '@/lib/features/keys';
import { formatINR, formatMonthly } from '@/lib/money';

/** Public price list: only features the platform has switched on for everyone (beta ones stay hidden). */
export async function PricingList() {
  await connection();
  const [platform, settings] = await Promise.all([loadPlatformFeatures(), loadPricingSettings()]);
  const keys = FEATURE_KEYS.filter((k) => platform[k]?.status === 'on');
  if (!keys.length) {
    return (
      <EmptyState
        title="Prices are coming soon"
        description="We’re getting features ready. Check back shortly."
      />
    );
  }
  return (
    <div className="grid gap-8">
      <Card variant="soft">
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Free starter pack</p>
            <p className="font-display text-h1 tabular">
              {formatINR(0)}
              <span className="ml-1 text-body font-normal text-ink-3">/month</span>
            </p>
            <p className="max-w-[60ch] text-small text-ink-2">
              Every feature marked Free, plus your workspace, batches, invites and student accounts. Add a paid
              feature and a base fee of {formatINR(settings.baseFeePaise)} a month applies.{' '}
              {settings.taxRateBps === 0 ? 'Prices include tax.' : `Plus ${settings.taxRateBps / 100}% tax.`}
            </p>
          </div>
          <Button asChild variant="primary" size="lg">
            <NextLink href="/sign-up">Choose your features</NextLink>
          </Button>
        </CardBody>
      </Card>
      {FEATURE_CATEGORIES.map((cat) => {
        const inCat = keys.filter((k) => FEATURE_CATALOG[k].category === cat.key);
        if (!inCat.length) return null;
        return (
          <section key={cat.key} aria-labelledby={`p-${cat.key}`} className="grid gap-3">
            <h2 id={`p-${cat.key}`} className="text-h2">
              {cat.label}
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {inCat.map((k) => {
                const def = FEATURE_CATALOG[k];
                const price = priceOf(k, settings);
                return (
                  <Card key={k} data-feature={k}>
                    <CardHeader
                      title={def.name}
                      description={def.description}
                      actions={
                        <span className="font-semibold tabular">{price ? formatMonthly(price) : 'Free'}</span>
                      }
                    />
                    <CardBody className="grid gap-1.5 pt-0 text-small text-ink-2">
                      {def.studentBenefit && (
                        <p className="flex items-start gap-1.5">
                          <GraduationCap aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
                          <span>
                            <strong className="text-ink">Students get:</strong> {def.studentBenefit}
                          </span>
                        </p>
                      )}
                      {def.dependsOn.length > 0 && (
                        <p className="text-caption text-ink-3">
                          Includes {def.dependsOn.map((d) => FEATURE_CATALOG[d].name).join(' and ')}, which it
                          needs.
                        </p>
                      )}
                    </CardBody>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
