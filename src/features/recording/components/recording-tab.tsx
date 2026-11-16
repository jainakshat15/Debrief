import 'server-only';
import { CloudUpload, RotateCcw } from 'lucide-react';
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Grid,
  Stack,
} from '@/components/ui';
import { getStudentContext } from '@/lib/context';
import { teacherContextForTab } from '../server/context';
import { getEnv } from '@/lib/env';
import { isEnabled } from '@/lib/features/engine';
import { ensureReconciler } from '../jobs';
import { getStudentRecordingData, getTeacherRecordingData } from '../server/queries';
import { BotTimeline } from './bot-timeline';
import { AutoRefresh, LiveStatusCard, type LiveStage } from './live-status';
import { RecordingReplay } from './recording-replay';
import { SendBotForm } from './send-bot-form';
import { FeatureOff, platformLabel, tabErrorState } from './shared';
import { StopBotButton } from './stop-bot-button';
import { UploadRecording } from './upload-recording';

const ACTIVE: ReadonlySet<string> = new Set(['pending', 'joining', 'waiting_room', 'recording', 'processing']);

function classEnded(startsAt: Date, durationMin: number): boolean {
  return startsAt.getTime() + durationMin * 60_000 < Date.now();
}

function secondsSince(iso: string): number {
  return Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
}

function stageOf(status: string): LiveStage {
  if (status === 'waiting_room') return 'waiting_room';
  if (status === 'recording') return 'recording';
  if (status === 'processing') return 'processing';
  return 'joining';
}

/** Teacher "Recording" tab: bot status, live progress, failure recovery, player + transcript, download. */
export async function TeacherRecordingTab({ classId, orgId }: { classId: string; orgId?: string }) {
  const ctx = await teacherContextForTab(orgId);
  if (!isEnabled(ctx, 'recording')) return <FeatureOff feature="Recording bot" audience="teacher" />;
  let data;
  try {
    data = await getTeacherRecordingData(ctx, classId);
  } catch (error) {
    return tabErrorState(error, 'Recording bot', 'teacher');
  }
  await ensureReconciler();
  const { cls, recording: rec } = data;
  const tz = ctx.timeZone;
  const maxBytes = getEnv().storage.maxUploadBytes;
  const platform = platformLabel(cls.meetingPlatform);
  const fmtTime = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz });

  const uploadCard = (title = 'Upload a recording', description = 'Recorded the class yourself? Upload the video or audio and Debrief transcribes it.') => (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>
        <UploadRecording classId={cls.id} orgId={cls.orgId} maxBytes={maxBytes} />
      </CardBody>
    </Card>
  );

  if (!rec || rec.status === 'deleted') {
    if (cls.status === 'cancelled') {
      return <EmptyState title="This class was cancelled" description="Nothing was recorded." />;
    }
    return (
      <Grid cols={2}>
        <Card>
          <CardHeader
            title="Record this class"
            description={
              classEnded(cls.startsAt, cls.durationMin)
                ? "This class wasn't recorded. Upload the recording, or send the bot if the meeting is still running."
                : cls.recordingSource === 'bot' && cls.meetingUrl
                ?`The bot joins ${platform ?? 'the meeting'} at ${fmtTime.format(new Date(cls.startsAt.getTime() - 2 * 60_000))} and records the class. Starting early? Send it now.`
                : 'Send the recording bot to the meeting. It joins, records and transcribes the class.'
            }
          />
          <CardBody>
            <SendBotForm classId={cls.id} defaultUrl={cls.meetingUrl} />
          </CardBody>
        </Card>
        {uploadCard()}
      </Grid>
    );
  }

  if (rec.status === 'pending') {
    return (
      <Grid cols={2}>
        <Card>
          <CardHeader
            title="The bot is scheduled"
            description={`${rec.botName ?? 'The bot'} joins ${platform ?? 'the meeting'} at ${rec.joinAt ? fmtTime.format(new Date(rec.joinAt)) : 'the start time'} and records the class. Students see nothing until you review it.`}
          />
          <CardBody>
            <Stack gap="md">
              <SendBotForm classId={cls.id} defaultUrl={rec.meetingUrl ?? cls.meetingUrl} label="Send the bot now" variant="secondary" />
              <BotTimeline history={rec.history} timeZone={tz} />
            </Stack>
          </CardBody>
        </Card>
        {uploadCard()}
      </Grid>
    );
  }

  if (ACTIVE.has(rec.status)) {
    const elapsed = rec.startedAt ? secondsSince(rec.startedAt) : null;
    return (
      <Stack gap="lg">
        <AutoRefresh ms={4000} />
        <LiveStatusCard
          stage={stageOf(rec.status)}
          upload={rec.source === 'upload'}
          botName={rec.botName}
          platform={platform}
          elapsedSec={elapsed}
          filename={rec.sourceFilename}
        />
        {rec.status === 'recording' && <StopBotButton classId={cls.id} />}
        {rec.source !== 'upload' && (
          <Card variant="soft">
            <CardHeader title="Bot status" titleAs="h4" />
            <CardBody>
              <BotTimeline history={rec.history} timeZone={tz} />
            </CardBody>
          </Card>
        )}
      </Stack>
    );
  }

  if (rec.status === 'failed') {
    return (
      <Stack gap="lg">
        <Alert tone="danger" title={rec.joinFailure ? 'The bot was not let in' : "We couldn't record this class"}>
          {rec.failureMessage ?? 'The recording failed.'} Try again, or upload the recording instead.
        </Alert>
        <Grid cols={2}>
          <Card>
            <CardHeader title="Try again" description="The bot joins the meeting straight away." />
            <CardBody>
              <SendBotForm classId={cls.id} defaultUrl={rec.meetingUrl ?? cls.meetingUrl} label="Try again" />
            </CardBody>
          </Card>
          {uploadCard('Upload instead')}
        </Grid>
        {rec.history.length > 0 && (
          <Card variant="soft">
            <CardHeader title="What happened" titleAs="h4" />
            <CardBody>
              <BotTimeline history={rec.history} timeZone={tz} />
            </CardBody>
          </Card>
        )}
      </Stack>
    );
  }

  // done
  const stageLabel =
    rec.source === 'upload'
      ? 'Uploaded recording'
      : `${platform ?? 'Meeting'} · recorded by bot`;
  return (
    <Stack gap="lg">
      {rec.transcriptStatus === 'failed' && (
        <Alert tone="warning" title="No transcript">
          {rec.failureMessage ?? 'The transcript could not be made for this recording.'}
        </Alert>
      )}
      <RecordingReplay
        src={data.playback.src}
        mimeType={data.playback.mimeType}
        durationSec={rec.durationSec}
        lines={data.segments}
        stageLabel={stageLabel}
        downloadUrl={data.playback.downloadUrl}
        speakers={data.participants}
        lanes={data.lanes}
        teacher
        belowPlayer={
          <details className="group rounded-md border border-line bg-surface p-3">
            <summary className="cursor-pointer text-small font-semibold text-ink">
              {rec.source === 'upload' ? 'Upload history' : 'Bot status timeline'}
            </summary>
            <div className="mt-3">
              <BotTimeline history={rec.history} timeZone={tz} />
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-caption text-ink-3">
              <RotateCcw aria-hidden className="size-3.5" />
              <span>Wrong recording? Upload a new file below and it replaces this one.</span>
            </div>
          </details>
        }
      />
      <details className="rounded-md border border-line bg-surface p-3">
        <summary className="flex cursor-pointer items-center gap-2 text-small font-semibold text-ink">
          <CloudUpload aria-hidden className="size-4" /> Replace the recording
        </summary>
        <div className="mt-3">
          <UploadRecording classId={cls.id} orgId={cls.orgId} maxBytes={maxBytes} />
        </div>
      </details>
    </Stack>
  );
}

/** Student "Recording" tab: the replay once the teacher has shared the class. */
export async function StudentRecordingTab({ classId }: { classId: string }) {
  let data;
  try {
    const ctx = await getStudentContext();
    data = await getStudentRecordingData(ctx, classId);
  } catch (error) {
    return tabErrorState(error, 'Recording', 'student');
  }
  if (!data.recording) {
    return (
      <EmptyState
        title={data.shared ? 'The recording is not ready yet' : 'Not shared yet'}
        description={
          data.shared
            ? 'Check back soon.'
            : 'Your teacher shares the recording after reviewing the class.'
        }
      />
    );
  }
  return (
    <RecordingReplay
      src={data.playback.src}
      mimeType={data.playback.mimeType}
      durationSec={data.recording.durationSec}
      lines={data.segments}
      stageLabel={data.recording.source === 'upload' ? 'Uploaded recording' : 'Class recording'}
      teacher={false}
    />
  );
}
