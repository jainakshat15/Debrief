import 'server-only';
import NextLink from 'next/link';
import { connection } from 'next/server';
import { GraduationCap, Sparkles } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState } from '@/components/ui';
import { loadPlatformFeatures, platformAllows } from '@/lib/features';
import { CLOUD_AI_OFFERED } from '@/lib/ai/cloud';
import { FEATURE_CATALOG, FEATURE_CATEGORIES, needsOwnAi } from '@/lib/features/catalog';
import { FEATURE_KEYS } from '@/lib/features/keys';
import { BySession, ButtonSkeleton } from './by-session';

/** Public feature list: what is switched on for everyone, and the AI features, which need the teacher's own AI. */
export async function FeatureList() {
  await connection();
  const platform = await loadPlatformFeatures();
  const reason = (k: (typeof FEATURE_KEYS)[number]) => platformAllows(platform[k], '', null).reason;
  const keys = FEATURE_KEYS.filter((k) => reason(k) === null || needsOwnAi(k, reason(k)));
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
              Everything below, plus your workspace, batches, invites and student accounts. AI features run
              {CLOUD_AI_OFFERED
                ? ' on your own AI: free on your computer, or with a key from Google, OpenAI and others.'
                : ' on your own computer, for free.'}
            </p>
          </div>
          <BySession
            fallback={<ButtonSkeleton size="lg" className="w-44" />}
            signedOut={
              <Button asChild variant="primary" size="lg">
                <NextLink href="/sign-up">Start as a teacher</NextLink>
              </Button>
            }
            signedIn={
              <Button asChild variant="primary" size="lg">
                <NextLink href="/continue">Open Debrief</NextLink>
              </Button>
            }
          />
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
                const needsAi = reason(k) !== null;
                return (
                  <Card key={k} data-feature={k}>
                    <CardHeader
                      title={def.name}
                      description={def.description}
                      actions={needsAi ? <Badge icon={<Sparkles aria-hidden />}>With your own AI</Badge> : undefined}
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
