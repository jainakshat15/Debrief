import 'server-only';
import NextLink from 'next/link';
import { connection } from 'next/server';
import { GraduationCap, Lock } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState } from '@/components/ui';
import { loadPlatformFeatures, platformAllows } from '@/lib/features';
import { FEATURE_CATALOG, FEATURE_CATEGORIES, isComingSoon } from '@/lib/features/catalog';
import { FEATURE_KEYS } from '@/lib/features/keys';

/** Public feature list: what is switched on for everyone, and the AI features that are coming soon. */
export async function FeatureList() {
  await connection();
  const platform = await loadPlatformFeatures();
  const reason = (k: (typeof FEATURE_KEYS)[number]) => platformAllows(platform[k], '', null).reason;
  const keys = FEATURE_KEYS.filter((k) => reason(k) === null || isComingSoon(k, reason(k)));
  if (!keys.some((k) => reason(k) === null)) {
    return (
      <EmptyState
        title="Features are coming soon"
        description="We’re getting things ready. Check back shortly."
      />
    );
  }
  return (
    <div className="grid gap-8">
      <Card variant="soft">
        <CardBody className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid gap-1">
            <p className="font-display text-h2">Free starter pack</p>
            <p className="max-w-[60ch] text-small text-ink-2">
              Every feature below that isn’t marked “Coming soon”, plus your workspace, batches, invites and
              student accounts.
            </p>
          </div>
          <Button asChild variant="primary" size="lg">
            <NextLink href="/sign-up">Start as a teacher</NextLink>
          </Button>
        </CardBody>
      </Card>
      {FEATURE_CATEGORIES.map((cat) => {
        const inCat = keys.filter((k) => FEATURE_CATALOG[k].category === cat.key);
        if (!inCat.length) return null;
        return (
          <section key={cat.key} aria-labelledby={`f-${cat.key}`} className="grid gap-3">
            <h2 id={`f-${cat.key}`} className="text-h2">
              {cat.label}
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {inCat.map((k) => {
                const def = FEATURE_CATALOG[k];
                const soon = reason(k) !== null;
                return (
                  <Card key={k} data-feature={k}>
                    <CardHeader
                      title={def.name}
                      description={def.description}
                      actions={soon ? <Badge icon={<Lock aria-hidden />}>Coming soon</Badge> : undefined}
                    />
                    {def.studentBenefit && (
                      <CardBody className="pt-0 text-small text-ink-2">
                        <p className="flex items-start gap-1.5">
                          <GraduationCap aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-3" />
                          <span>
                            <strong className="text-ink">Students get:</strong> {def.studentBenefit}
                          </span>
                        </p>
                      </CardBody>
                    )}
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
