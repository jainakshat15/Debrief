'use client';

import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { Captions } from 'lucide-react';
import { Alert, Button, Card, CardBody, CardHeader, ProgressBar } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { tellApp, useAppState, useDesktopApp, type AppRecording } from '@/lib/desktop/bridge';
import { jobText } from './desktop-home';

/** On a recording without a transcript: progress inside the desktop app, how to get one everywhere else. */
export function TranscriptOnDevice({ recording, userId }: { recording: AppRecording; userId: string }) {
  const app = useDesktopApp();
  const router = useRouter();
  const { state, refresh } = useAppState();
  const job = state?.jobs.find((j) => j.id === recording.id);
  const done = job?.phase === 'done';
  const shown = useRef(false);
  useEffect(() => {
    if (!done || shown.current) return;
    shown.current = true;
    router.refresh();
  }, [done, router]);

  if (!app)
    return (
      <Alert
        tone="info"
        title="Want a transcript of this class?"
        action={
          <Button asChild size="sm">
            <NextLink href="/teach/app">Get the desktop app</NextLink>
          </Button>
        }
      >
        The Debrief app for your computer writes down what everyone said, for free.
      </Alert>
    );
  if (!state || done) return null;

  const tell = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That didn’t work.');
    }
    refresh();
  };
  const busy = job?.phase === 'downloading' || job?.phase === 'transcribing';
  return (
    <Card data-testid="transcript-on-device" data-phase={job?.phase ?? 'none'}>
      <CardHeader
        titleAs="h3"
        title="Transcript"
        description={
          job ? jobText(job, state) : 'Turn this class into text on this computer. You can keep working.'
        }
        actions={
          !job ? (
            <Button
              size="sm"
              variant="primary"
              iconLeft={<Captions aria-hidden />}
              onClick={() => void tell(tellApp('transcribe', { recording, userId }))}
            >
              Make a transcript
            </Button>
          ) : job.phase === 'failed' ? (
            <Button
              size="sm"
              onClick={() => void tell(tellApp('job_action', { id: job.id, action: 'retry' }))}
            >
              Try again
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() =>
                void tell(tellApp('job_action', { id: job.id, action: job.paused ? 'resume' : 'pause' }))
              }
            >
              {job.paused ? 'Go on' : 'Pause'}
            </Button>
          )
        }
      />
      {job && busy && (
        <CardBody>
          <ProgressBar label={jobText(job, state)} hideLabel value={job.progress} max={1} />
        </CardBody>
      )}
    </Card>
  );
}
