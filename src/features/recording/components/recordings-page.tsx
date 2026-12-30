import 'server-only';
import NextLink from 'next/link';
import { Settings } from 'lucide-react';
import { Alert, Button, Page, PageHeader, Pagination } from '@/components/ui';
import { getTeacherContext } from '@/lib/context';
import { isEnabled } from '@/lib/features/engine';
import { recorderSeen } from '../server/desktop';
import { driveStatus } from '../server/drive';
import { listRecordings } from '../server/library';
import { RecordingsList } from './recordings-list';
import { RecordingOff } from './recording-off';

/** /teach/recordings: every recorded class and its transcript. How recording works is one step away. */
export async function RecordingsPage({ page }: { page: number }) {
  const ctx = await getTeacherContext();
  if (!isEnabled(ctx, 'recording')) return <RecordingOff />;
  const current = Number.isInteger(page) && page > 0 && page < 10_000 ? page : 1;
  const [{ items, pages }, drive, seen] = await Promise.all([
    listRecordings(ctx, current),
    driveStatus(ctx.userId),
    recorderSeen(ctx.userId),
  ]);
  const ready = drive.connected && !!seen;
  return (
    <Page>
      <PageHeader
        title="Recordings"
        description="Your recorded classes and what was said in them."
        actions={
          <Button asChild variant="secondary" iconLeft={<Settings aria-hidden />}>
            <NextLink href="/teach/recorder">Recorder settings</NextLink>
          </Button>
        }
      />
      {drive.needsReconnect ? (
        <Alert
          tone="warning"
          title="Google Drive is disconnected"
          action={
            <Button asChild size="sm">
              <NextLink href="/teach/recorder">Connect again</NextLink>
            </Button>
          }
        >
          New classes can’t be saved and old videos don’t play until you connect it again.
        </Alert>
      ) : (
        !ready &&
        items.length > 0 && (
          <Alert
            tone="info"
            title="Record your next class from Chrome"
            action={
              <Button asChild size="sm">
                <NextLink href="/teach/recorder">Set it up</NextLink>
              </Button>
            }
          >
            Add the recorder and connect Google Drive. It takes about two minutes.
          </Alert>
        )
      )}
      <RecordingsList items={items} userId={ctx.userId} timeZone={ctx.timeZone} ready={ready} firstPage={current === 1} />
      {pages > 1 && (
        <Pagination
          page={current}
          pageCount={pages}
          getHref={(n) => (n === 1 ? '/teach/recordings' : `/teach/recordings?page=${n}`)}
          label="Pages of recordings"
        />
      )}
    </Page>
  );
}
