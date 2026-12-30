import 'server-only';
import { Page, PageHeader } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { getEnv } from '@/lib/env';
import { isEnabled } from '@/lib/features/engine';
import { RECORDER_VERSION } from '../recorder-version';
import { recorderSeen } from '../server/desktop';
import { driveStatus } from '../server/drive';
import { RecordingOff } from './recording-off';
import { RecorderSetup } from './recorder-setup';

/** /teach/recorder: install the Chrome extension, connect Google Drive, choose the folder. */
export async function RecorderPage({ drive }: { drive: string | undefined }) {
  const ctx = await getTeacherContext();
  if (!isEnabled(ctx, 'recording')) return <RecordingOff />;
  const seen = await recorderSeen(ctx.userId);
  return (
    <Page>
      <PageHeader
        backHref="/teach/recordings"
        backLabel="Recordings"
        title="Recorder settings"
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
