import NextLink from 'next/link';
import { Button, FeatureOffState, Page } from '@/components/ui';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';

/** Full-page "isn't turned on" state for teacher (with a link to feature settings) and student pages. */
export function FeatureOffPage({
  feature,
  audience,
}: {
  feature: FeatureKey;
  audience: 'teacher' | 'student';
}) {
  return (
    <Page>
      <FeatureOffState
        titleAs="h1"
        feature={FEATURE_CATALOG[feature].name}
        action={
          audience === 'teacher' ? (
            <Button asChild variant="primary">
              <NextLink href="/teach/settings?section=features">Open feature settings</NextLink>
            </Button>
          ) : undefined
        }
      />
    </Page>
  );
}
