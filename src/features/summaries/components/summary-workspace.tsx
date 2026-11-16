'use client';

import { FileText, List, MessageCircle, Pencil, RefreshCw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  IconButton,
  InfoTip,
  SegmentedControl,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
// Optional integration: class_qa's public UI entry, rendered only when class_qa is on for the class's teacher.
// eslint-disable-next-line no-restricted-imports -- class_qa's public UI entry (src/features/class_qa/ui.ts)
import { AskComposer, useTranscriptComments, type CommentThreads } from '@/features/class_qa/ui';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import {
  MediaPlayer,
  PlayerProvider,
  SpeakerLanes,
  TranscriptPanel,
  fmtClock,
  useOptionalPlayer,
  type PlayerMarker,
  type SpeakerLaneView,
} from '@/features/recording/ui';
import { regenerateAction, updateSummaryAction } from '../actions';
import type { MomentView, QuestionMarker, TopicView } from '../server/service';
import { TopicCard } from './topic-card';

export interface WorkspaceProps {
  classId: string;
  teacher: boolean;
  tldr: string | null;
  followUps: string[];
  topics: TopicView[];
  moments: MomentView[];
  todos: { id: string; text: string; audience?: 'teacher' | 'student' }[];
  questions: QuestionMarker[];
  recording: {
    segments: { id: string; startSec: number; endSec: number; speaker: string; speakerKey: string; text: string }[];
    src: string | null;
    mimeType: string | null;
    durationSec: number;
    stageLabel: string;
    /** "Who talked when" (teacher only). */
    lanes?: SpeakerLaneView[];
  } | null;
  /** Per-line transcript comments (class_qa on). */
  comments?: { threads: CommentThreads } | null;
  /** Rendered between the publish bar and the player (student due-date strip). */
  strip?: ReactNode;
  generatingSection: string | null;
  canAsk?: boolean;
  teacherFirstName?: string;
  /** Rendered above the layout (publish bar, status). */
  top?: ReactNode;
}

const NO_THREADS: CommentThreads = {};

function TldrBlock({ classId, tldr, teacher, regenerating }: { classId: string; tldr: string | null; teacher: boolean; regenerating: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(tldr ?? '');
  const [busy, setBusy] = useState(false);
  if (regenerating) return <p className="text-small text-ink-3" role="status">Rewriting the summary…</p>;
  if (editing) {
    return (
      <div className="grid gap-2">
        <Textarea aria-label="Class summary (TL;DR)" value={draft} maxLength={800} onChange={(e) => setDraft(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const res = await updateSummaryAction({ classId, tldr: draft });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error.message);
              toast.success('Summary saved');
              setEditing(false);
              router.refresh();
            }}
          >
            Save summary
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-1">
      <p className="rounded-md bg-surface-2 px-3 py-2 text-body text-ink">{tldr}</p>
      {teacher && (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconLeft={<RefreshCw />}
            onClick={async () => {
              const res = await regenerateAction({ classId, section: 'tldr' });
              if (!res.ok) return void toast.error(res.error.message);
              toast.info('Rewriting the summary…');
              router.refresh();
            }}
          >
            Regenerate
          </Button>
        </div>
      )}
    </div>
  );
}

function FollowUps({ classId, items, teacher }: { classId: string; items: string[]; teacher: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(items.join('\n'));
  if (!items.length && !teacher) return null;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">Before the next class</span>
        {teacher && !editing && (
          <Button size="sm" variant="ghost" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
            Edit
          </Button>
        )}
      </div>
      {editing ? (
        <div className="grid gap-2">
          <Textarea aria-label="Follow-ups, one per line" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                const res = await updateSummaryAction({ classId, followUps: draft.split('\n') });
                if (!res.ok) return void toast.error(res.error.message);
                toast.success('Follow-ups saved');
                setEditing(false);
                router.refresh();
              }}
            >
              Save follow-ups
            </Button>
          </div>
        </div>
      ) : items.length ? (
        <ul className="ms-5 list-disc text-small text-ink-2">
          {items.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : (
        <p className="text-small text-ink-3">No follow-ups.</p>
      )}
    </div>
  );
}

function MomentsList({ moments }: { moments: MomentView[] }) {
  const player = useOptionalPlayer();
  if (!moments.length) return null;
  return (
    <div className="grid gap-1.5">
      <span className="eyebrow">Key moments</span>
      <ul className="grid gap-1">
        {moments.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              disabled={!player}
              onClick={() => player?.seek(m.atSec, true)}
              className="flex w-full items-baseline gap-2 rounded-sm px-1 py-1 text-left hover:bg-surface-2 focus-visible:focus-ring disabled:hover:bg-transparent"
            >
              <span className="font-mono text-caption text-accent-ink">{fmtClock(m.atSec)}</span>
              <span className="text-small">
                {m.title && <b className="text-ink">{m.title}: </b>}
                <span className="text-ink-2">{m.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Body({ props, marker, setMarker }: { props: WorkspaceProps; marker: QuestionMarker | null; setMarker: (m: QuestionMarker | null) => void }) {
  const { classId, teacher, topics, recording, questions } = props;
  const player = useOptionalPlayer();
  const [pane, setPane] = useState<'topics' | 'transcript'>('topics');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [ask, setAsk] = useState<number | null>(null);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const commentsOn = !!props.comments && !!recording;
  // Deep links (`?t=754` from a chat card, a notification or a moment chip) open the recording at that moment.
  useEffect(() => {
    const t = Number(new URLSearchParams(window.location.search).get('t'));
    if (player && Number.isFinite(t) && t > 0) player.seek(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);
  const comments = useTranscriptComments({ classId, as: teacher ? 'teacher' : 'student', threads: props.comments?.threads ?? NO_THREADS });
  const regeneratingAll = props.generatingSection === 'all';
  const markers: PlayerMarker[] = [
    ...questions.map((q) => ({ id: q.id, atSec: q.atSec, kind: 'question' as const, label: `${q.author.split(' ')[0]}: ${q.text.slice(0, 60)}` })),
    ...(commentsOn
      ? Object.entries(comments.threads).flatMap(([segmentId, list]) => {
          const first = list[0];
          return first
            ? [{ id: `c:${segmentId}`, atSec: first.atSec, kind: 'moment' as const, label: `${first.author.split(' ')[0]}: ${first.body.slice(0, 60)}${list.length > 1 ? ` (+${list.length - 1})` : ''}` }]
            : [];
        })
      : []),
  ].sort((a, b) => a.atSec - b.atSec);
  const playerTopics = topics.map((t) => ({ id: t.id, title: t.title, startSec: t.startSec, endSec: t.endSec }));
  const openAsk = (t: number) => {
    player?.setPlaying(false);
    player?.seek(t);
    setMarker(null);
    setAsk(t);
  };

  const topicsPane = (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-h4">
          {topics.length} topic{topics.length === 1 ? '' : 's'}
          {teacher && (
            <InfoTip label="Topics">
              AI splits the class into topics. The coloured label shows how well students seemed to follow each one, from their questions and answers: Understood, Partly understood or Needs practice. Only you see it.
            </InfoTip>
          )}
        </h3>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(topics.map((t) => t.id)))}>
            Expand all
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(new Set())}>
            Collapse all
          </Button>
        </div>
      </div>
      {props.tldr && <TldrBlock classId={classId} tldr={props.tldr} teacher={teacher} regenerating={props.generatingSection === 'tldr'} />}
      <div className="grid gap-2">
        {topics.map((t, i) => (
          <TopicCard
            key={t.id}
            classId={classId}
            topic={t}
            index={i}
            open={open.has(t.id)}
            onToggle={(v) => setOpen((cur) => {
              const next = new Set(cur);
              if (v) next.add(t.id);
              else next.delete(t.id);
              return next;
            })}
            teacher={teacher}
            questions={teacher ? questions : []}
            hasRecording={!!recording}
            regenerating={regeneratingAll || props.generatingSection === t.id}
            {...(props.canAsk ? { onAsk: openAsk } : {})}
          />
        ))}
      </div>
      <MomentsList moments={props.moments} />
      <FollowUps classId={classId} items={props.followUps} teacher={teacher} />
      {props.todos.length > 0 && (
        <div className="grid gap-1.5">
          <span className="eyebrow">{teacher ? 'Action items' : 'Your to-dos'}</span>
          <ul className="grid gap-1 text-small text-ink-2">
            {props.todos.map((t) => (
              <li key={t.id} className="flex items-baseline gap-2">
                {teacher && <Badge size="sm" tone={t.audience === 'teacher' ? 'info' : 'accent'}>{t.audience === 'teacher' ? 'For you' : 'Students'}</Badge>}
                {t.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  if (!recording) {
    return <Card><CardBody>{topicsPane}</CardBody></Card>;
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <div className="grid gap-3 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]">
        <MediaPlayer
          src={recording.src}
          mimeType={recording.mimeType}
          segments={recording.segments}
          topics={playerTopics}
          markers={markers}
          stageLabel={recording.stageLabel}
          onMarkerClick={(m) => {
            if (m.id.startsWith('c:')) {
              const segmentId = m.id.slice(2);
              player?.setPlaying(false);
              player?.seek(m.atSec);
              setAsk(null);
              setMarker(null);
              setPane('transcript');
              comments.openThread(segmentId);
              setScrollTo(segmentId);
              return;
            }
            const q = questions.find((x) => x.id === m.id) ?? null;
            player?.setPlaying(false);
            if (q) player?.seek(q.atSec);
            setAsk(null);
            setMarker(q);
          }}
          actions={
            props.canAsk ? (
              <Button size="sm" iconLeft={<MessageCircle />} onClick={() => openAsk(Math.floor(player?.time ?? 0))}>
                Ask about {fmtClock(player?.time ?? 0)}
              </Button>
            ) : null
          }
        />
        {teacher && recording.lanes && recording.lanes.length > 0 && (
          <SpeakerLanes lanes={recording.lanes} durationSec={recording.durationSec} />
        )}
        {ask !== null && props.canAsk && (
          <AskComposer
            classId={classId}
            atSec={ask}
            durationSec={recording.durationSec}
            teacherFirstName={props.teacherFirstName ?? 'your teacher'}
            onClose={() => setAsk(null)}
          />
        )}
        {marker && (
          <Card variant="soft">
            <CardBody>
              <div className="grid gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 text-small">
                    <b>{marker.author}</b>
                    <span className="text-ink-3">asked at</span>
                    <Button size="sm" variant="secondary" className="font-mono" onClick={() => player?.seek(marker.atSec, true)}>
                      {fmtClock(marker.atSec)}
                    </Button>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={marker.answered ? 'success' : 'warning'}>{marker.answered ? 'Answered' : 'Waiting for a reply'}</Badge>
                    <IconButton label="Close" icon={<X />} onClick={() => setMarker(null)} />
                  </span>
                </div>
                <p className="text-body">{marker.text}</p>
                {teacher && (
                  <div>
                    <Button asChild size="sm">
                      <a href={`/teach/questions?q=${marker.id}`}>Reply</a>
                    </Button>
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
        )}
      </div>
      <Card>
        <CardBody>
          <div className="grid gap-4">
            <SegmentedControl
              aria-label="Show topics or transcript"
              value={pane}
              onValueChange={setPane}
              options={[
                { value: 'topics', label: 'Topics', icon: <List /> },
                { value: 'transcript', label: 'Transcript', icon: <FileText /> },
              ]}
            />
            {pane === 'topics' ? (
              topicsPane
            ) : (
              <TranscriptPanel
                lines={recording.segments}
                topics={playerTopics}
                copyable={teacher}
                {...(commentsOn
                  ? {
                      lineAction: comments.lineAction,
                      lineBelow: comments.lineBelow,
                      scrollToId: scrollTo,
                      hint: `Click a line to play it · ${comments.count ? `${comments.count} comment${comments.count === 1 ? '' : 's'} · ` : ''}${
                        teacher ? 'comment on a line to start a thread students can reply to' : 'comment on a line to ask or discuss'
                      }`,
                    }
                  : {})}
              />
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

/** The Summary tab body (teacher and student): player with topic timeline + topics/transcript side pane. */
export function SummaryWorkspace(props: WorkspaceProps) {
  const [marker, setMarker] = useState<QuestionMarker | null>(null);
  if (!props.topics.length && !props.tldr) {
    return <EmptyState title="No summary yet" description="The summary appears here once it is written." />;
  }
  return (
    <div className="grid gap-4">
      {props.top}
      {props.strip}
      {props.recording ? (
        <PlayerProvider durationSec={props.recording.durationSec} hasMedia={!!props.recording.src}>
          <Body props={props} marker={marker} setMarker={setMarker} />
        </PlayerProvider>
      ) : (
        <Body props={props} marker={marker} setMarker={setMarker} />
      )}
    </div>
  );
}
