'use client';

import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { Captions, FileText, Pause, Play, RefreshCw, RotateCcw, Settings2, Video, X } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  IconButton,
  ProgressBar,
} from '@/components/ui';
import { makeRun, type Run } from '@/features/_platform/client';
import { formatDateTime } from '@/lib/dates';
import { tellApp, useAppState, useDesktopApp, type AppJob, type AppState } from '@/lib/desktop/bridge';
import { fmtMinutes } from '../format';
import type { RecordingListItem } from '../server/library';
import { jobText } from './app-job';

/** Recorded classes with their transcripts. Inside the desktop app the rows show, and control, its work. */
export function RecordingsList({
  items,
  userId,
  timeZone,
  ready,
  firstPage,
}: {
  items: RecordingListItem[];
  userId: string;
  timeZone: string;
  /** The recorder is set up. */
  ready: boolean;
  firstPage: boolean;
}) {
  const app = useDesktopApp();
  const router = useRouter();
  const { state, refresh } = useAppState();
  const run = makeRun(refresh);
  const jobs = new Map(state?.jobs.map((j) => [j.id, j]));

  // A transcript the app has just finished: ask for the list again, once each.
  const seen = useRef(new Set<string>());
  const fresh = items.filter((i) => i.transcript !== 'done' && jobs.get(i.id)?.phase === 'done').map((i) => i.id);
  const news = fresh.join();
  useEffect(() => {
    const ids = news.split(',').filter((id) => id && !seen.current.has(id));
    if (!ids.length) return;
    ids.forEach((id) => seen.current.add(id));
    router.refresh();
  }, [news, router]);

  // Work on recordings that aren't on this page (another workspace, further back) stays reachable.
  const listed = new Set(items.map((i) => i.id));
  const others = firstPage ? (state?.jobs ?? []).filter((j) => !listed.has(j.id) && j.phase !== 'done') : [];
  const without = items.some((i) => i.onDevice);

  return (
    <div className="grid gap-4">
      {state && !state.online && (
        <Alert tone="warning" title="No internet">
          Downloads and finished transcripts wait here and go on by themselves.
        </Alert>
      )}
      {!app && without && (
        <Alert
          tone="info"
          title="Get transcripts of these classes"
          action={
            <Button asChild size="sm">
              <NextLink href="/download">Get the desktop app</NextLink>
            </Button>
          }
        >
          The Debrief app for your computer writes down who said what, for free.
        </Alert>
      )}
      <Card data-testid="recordings">
        {app && (
          <CardHeader
            titleAs="h2"
            title="Transcripts"
            description="Made one class at a time, in the background. You can close the app any time; it goes on where it stopped."
            actions={
              <>
                <Button
                  size="sm"
                  iconLeft={<RefreshCw aria-hidden />}
                  onClick={() => {
                    router.refresh();
                    void run(tellApp('check_recordings'));
                  }}
                >
                  Look for recordings
                </Button>
                <Button asChild size="sm" variant="ghost" iconLeft={<Settings2 aria-hidden />}>
                  <NextLink href="/teach/settings?section=transcripts">Speech model</NextLink>
                </Button>
              </>
            }
          />
        )}
        <CardBody>
          {items.length + others.length === 0 ? (
            <EmptyState
              icon={<Video />}
              title="No recordings yet"
              description={
                ready
                  ? 'Record a class with the Debrief recorder in Chrome. It shows up here when the class ends.'
                  : 'Set up the recorder once, then record a class with one click. It shows up here when the class ends.'
              }
              action={
                ready ? undefined : (
                  <Button asChild variant="primary">
                    <NextLink href="/teach/recorder">Set up the recorder</NextLink>
                  </Button>
                )
              }
            />
          ) : (
            <ul className="grid divide-y divide-line">
              {others.map((j) => (
                <Row
                  key={j.id}
                  id={j.id}
                  classId={j.classId}
                  title={j.title || 'Class'}
                  job={j}
                  state={state}
                  run={run}
                />
              ))}
              {items.map((i) => (
                <Row
                  key={i.id}
                  id={i.id}
                  classId={i.classId}
                  title={i.title}
                  meta={[formatDateTime(i.at, { timeZone }), i.durationSec ? fmtMinutes(i.durationSec) : null]
                    .filter(Boolean)
                    .join(' · ')}
                  item={i}
                  job={i.transcript === 'done' ? undefined : jobs.get(i.id)}
                  state={state}
                  run={run}
                  onTranscribe={() =>
                    void run(
                      tellApp('transcribe', {
                        recording: {
                          id: i.id,
                          orgId: i.orgId,
                          classId: i.classId,
                          title: i.title,
                          durationSec: i.durationSec,
                        },
                        userId,
                      }),
                    )
                  }
                />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

const LIVE: Partial<Record<RecordingListItem['status'], string>> = {
  joining: 'Joining',
  waiting_room: 'In the waiting room',
  recording: 'Recording now',
  processing: 'Getting ready',
};

function Row({
  id,
  classId,
  title,
  meta,
  item,
  job,
  state,
  run,
  onTranscribe,
}: {
  id: string;
  classId: string;
  title: string;
  meta?: string;
  item?: RecordingListItem;
  job: AppJob | undefined;
  state: AppState | null;
  run: Run;
  onTranscribe?: () => void;
}) {
  const act = (action: 'pause' | 'resume' | 'retry' | 'remove') => void run(tellApp('job_action', { id, action }));
  const open = job && job.phase !== 'done' && state ? job : undefined;
  const note = open && state ? jobText(open, state) : item?.problem;
  let side: ReactNode;
  if (open)
    side = (
      <>
        {open.phase === 'failed' ? (
          <Button size="sm" iconLeft={<RotateCcw aria-hidden />} onClick={() => act('retry')}>
            Try again
          </Button>
        ) : open.paused ? (
          <Button size="sm" iconLeft={<Play aria-hidden />} onClick={() => act('resume')}>
            Go on
          </Button>
        ) : (
          <Button size="sm" iconLeft={<Pause aria-hidden />} onClick={() => act('pause')}>
            Pause
          </Button>
        )}
        <IconButton
          size="sm"
          variant="ghost"
          icon={<X />}
          label={`Stop making a transcript of ${title}`}
          onClick={() => act('remove')}
        />
      </>
    );
  else if (item && LIVE[item.status]) side = <Badge tone="info">{LIVE[item.status]}</Badge>;
  else if (item?.status === 'failed') side = <Badge tone="danger">Not recorded</Badge>;
  else if (item?.transcript === 'done' || job?.phase === 'done')
    side = (
      <Badge tone="success" icon={<FileText aria-hidden />}>
        Transcript
      </Badge>
    );
  else if (item?.transcript === 'processing') side = <Badge tone="info">Making the transcript</Badge>;
  else if (state && item?.onDevice && onTranscribe)
    side = (
      <Button size="sm" iconLeft={<Captions aria-hidden />} onClick={onTranscribe}>
        Make a transcript
      </Button>
    );
  else side = <Badge>No transcript</Badge>;

  return (
    <li
      data-testid={open ? 'app-job' : 'recording-row'}
      data-phase={open?.phase}
      className="grid gap-2 py-3 first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="grid min-w-0 flex-[1_1_220px] gap-0.5">
          <NextLink
            href={`/teach/classes/${classId}?tab=recording`}
            className="truncate rounded-xs font-semibold text-ink hover:underline focus-visible:focus-ring"
          >
            {title}
          </NextLink>
          {meta && <span className="text-small text-ink-3">{meta}</span>}
          {note && (
            <span className={open?.phase === 'failed' || item?.problem ? 'text-small text-danger' : 'text-small text-ink-2'}>
              {note}
            </span>
          )}
        </div>
        {side}
      </div>
      {open && state && (open.phase === 'downloading' || open.phase === 'transcribing') && (
        <ProgressBar label={jobText(open, state)} hideLabel value={open.progress} max={1} />
      )}
    </li>
  );
}
