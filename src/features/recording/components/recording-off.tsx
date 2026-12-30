import NextLink from 'next/link';
import { Button, FeatureOffState, Page } from '@/components/ui';

/** The recording pages for a teacher who has the feature turned off. */
export function RecordingOff() {
  return (
    <Page>
      <FeatureOffState
        titleAs="h1"
        feature="Class recording"
        action={
          <Button asChild variant="primary">
            <NextLink href="/teach/settings?section=features">Open feature settings</NextLink>
          </Button>
        }
      />
    </Page>
  );
}
