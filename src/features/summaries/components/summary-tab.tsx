import 'server-only';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { Alert, Card, CardBody, CardHeader, EmptyState, Spinner } from '@/components/ui';
import { AutoRefresh, FeatureOff, LiveStatusCard, platformLabel, tabErrorState } from '@/features/recording/ui';
import { teacherContextForTab } from '@/features/recording';
import { getStudentContext } from '@/lib/context';
import { isEnabled } from '@/lib/features/engine';
import { threadsForStudentClass, threadsForTeacherClass } from '@/features/class_qa';
import { studentDueItems } from '../server/due';
import { getStudentSummary, getTeacherSummary } from '../server/service';
import { DueStrip } from './due-strip';
import { QuickReview } from './quick-review';
import { SummaryWorkspace } from './summary-workspace';
import { TeacherSummary } from './teacher-summary';

async function load<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

function GeneratingCard({ steps }: { steps: string[] }) {
  return (
    <Card>
      <CardHeader title="Writing your class" description="This takes about a minute. You can leave this page; we'll notify you when it's ready." />
      <CardBody>
        <ol className="grid gap-2" aria-live="polite">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-2 text-small text-ink-2">
              {i === 0 ? <Spinner className="size-4" /> : <span aria-hidden className="grid size-4 place-items-center rounded-full border border-line text-[10px]">{i + 1}</span>}
              {s}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

/** Teacher "Summary" tab: live status → quick review → writing → summary with share, edit, versions. */
export async function TeacherSummaryTab({ classId, orgId }: { classId: string; orgId?: string }) {
  const ctx = await teacherContextForTab(orgId);
  if (!isEnabled(ctx, 'summaries')) return <FeatureOff feature="AI class summaries" audience="teacher" />;
  const res = await load(() => getTeacherSummary(ctx, classId));
  if (!res.ok) return tabErrorState(res.error, 'AI class summaries', 'teacher');
  const data = res.data;
  const status = data.cls.status;
  const s = data.summary;

  if (status === 'scheduled' || status === 'cancelled') {
    return (
      <EmptyState
        icon={<Sparkles />}
        title={status === 'cancelled' ? 'This class was cancelled' : 'Nothing to summarise yet'}
        description={status === 'cancelled' ? 'There is no recording.' : 'After the class is recorded you review it here, then Debrief writes the summary.'}
      />
    );
  }
  if (status === 'bot_joining' || status === 'recording' || (status === 'processing' && !data.recording)) {
    return (
      <>
        <AutoRefresh ms={4000} />
        <LiveStatusCard
          stage={status === 'bot_joining' ? 'joining' : status === 'recording' ? 'recording' : 'processing'}
          upload={false}
          botName={null}
          platform={platformLabel(data.cls.meetingPlatform)}
          elapsedSec={null}
          filename={null}
        />
      </>
    );
  }
  if (status === 'failed' && !data.recording) {
    return (
      <Alert tone="danger" title="This class wasn't recorded" icon={<AlertTriangle />}>
        Open the Recording tab to try again or upload the recording.
      </Alert>
    );
  }
  if (!data.recording) {
    return <EmptyState icon={<Sparkles />} title="Nothing to summarise yet" description="The summary is written from the class recording." />;
  }
  if (s?.status === 'generating' && (s.generatingSection === 'all' || !s.tldr)) {
    const steps = [
      'Reading the transcript',
      data.cls.reviewMode === 'auto' ? 'Finding topics' : 'Applying your topics',
      'Linking topics to the syllabus',
      'Writing topic summaries',
      ...(data.cls.sections.todos ? ['Writing action items'] : []),
      ...(data.cls.contentTypes.length && data.features.aiContent ? [`Creating ${data.cls.contentTypes.join(', ')}`] : []),
    ];
    return (
      <>
        <AutoRefresh ms={3000} />
        <GeneratingCard steps={steps} />
      </>
    );
  }
  if (!s?.tldr && data.recording.segments.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles />}
        title="No transcript for this class"
        description="Summaries are written from a transcript, and this recording has none. You can watch and share it from the Recording tab."
      />
    );
  }
  if (!s?.tldr) {
    return (
      <div className="grid gap-4">
        {s?.status === 'failed' && (
          <Alert tone="danger" title="The summary couldn't be written">
            {s.error ?? 'Something went wrong.'} Check your answers and try again.
          </Alert>
        )}
        <div className="grid gap-1">
          <h2 className="text-h2">A few quick questions</h2>
          <p className="text-small text-ink-2">Before Debrief writes the summary, action items and content. Students see nothing until you share.</p>
        </div>
        {data.topics.length === 0 && <AutoRefresh ms={5000} />}
        <QuickReview data={data} />
      </div>
    );
  }
  // Optional integration: per-line transcript comments when class_qa is on.
  const comments =
    isEnabled(ctx, 'class_qa') && data.recording
      ? await load(() => threadsForTeacherClass(ctx, classId)).then((r) => (r.ok ? { threads: r.data } : null))
      : null;
  return (
    <>
      {s.status === 'generating' && <AutoRefresh ms={3000} />}
      <TeacherSummary data={data} timeZone={ctx.timeZone} comments={comments} />
    </>
  );
}

/** Student "Summary" tab: video + topic timeline + topics + key moments; "Ask about this moment" with class_qa. */
export async function StudentSummaryTab({ classId }: { classId: string }) {
  const res = await load(async () => getStudentSummary(await getStudentContext(), classId));
  if (!res.ok) return tabErrorState(res.error, 'Class summaries', 'student');
  const d = res.data;
  if (d.status === 'not_shared') {
    return <EmptyState icon={<Sparkles />} title="Not shared yet" description={`${d.teacherFirstName} shares the summary after reviewing the class.`} />;
  }
  const ctx = await getStudentContext();
  const [due, threads] = await Promise.all([
    load(() => studentDueItems(ctx, classId)),
    // threadsForStudentClass re-checks class_qa (student side) and that the summary is shared with this student.
    d.recording ? load(() => threadsForStudentClass(ctx, classId)) : Promise.resolve(null),
  ]);
  const comments = threads?.ok && threads.data.canComment ? { threads: threads.data.threads } : null;
  return (
    <SummaryWorkspace
      classId={d.classId}
      teacher={false}
      tldr={d.tldr}
      followUps={d.followUps}
      topics={d.topics}
      moments={d.moments}
      todos={d.todos}
      questions={d.questions}
      recording={
        d.recording
          ? { segments: d.recording.segments, src: d.recording.playback.src, mimeType: d.recording.playback.mimeType, durationSec: d.recording.durationSec, stageLabel: 'Class recording' }
          : null
      }
      generatingSection={null}
      comments={comments}
      strip={due.ok ? <DueStrip items={due.data} timeZone={ctx.timeZone} /> : null}
      canAsk={d.canAsk && !!d.recording}
      teacherFirstName={d.teacherFirstName}
    />
  );
}
