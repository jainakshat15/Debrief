import 'server-only';
import NextLink from 'next/link';
import { Button, FeatureOffState, Page, PageHeader } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { getEnv } from '@/lib/env';
import { isEnabled } from '@/lib/features/engine';
import { RECORDER_VERSION } from '../recorder-version';
import { recorderSeen } from '../server/desktop';
import { driveStatus } from '../server/drive';
import { RecorderSetup } from './recorder-setup';

/** /teach/recorder: install the Chrome extension, connect Google Drive, choose the folder. */
export async function RecorderPage({ drive }: { drive: string | undefined }) {
  const ctx = await getTeacherContext();
  if (!isEnabled(ctx, 'recording')) {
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
  const seen = await recorderSeen(ctx.userId);
  return (
    <Page>
      <PageHeader
        title="Class recorder"
        description="Record Google Meet, Zoom, Teams and Webex classes from Chrome. Videos are saved in your own Google Drive and play here."
      />
      <RecorderSetup
        drive={await driveStatus(ctx.userId)}
        result={drive}
        storeUrl={getEnv().extensionStoreUrl}
        version={RECORDER_VERSION}
        lastSeen={seen?.lastSeenAt.toISOString() ?? null}
      />
    </Page>
  );
}
