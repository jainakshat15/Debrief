'use client';

import { BookOpen, ChevronDown, MessageCircle, Pencil, Play, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, Chip, Input, Textarea, Tooltip, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { fmtClock, topicBg, useOptionalPlayer } from '@/features/recording/ui';
import { regenerateAction, updateTopicAction } from '../actions';
import type { QuestionMarker, TopicView } from '../server/service';

const SIGNAL: Record<'good' | 'mixed' | 'weak', { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  good: { label: 'Understood', tone: 'success' },
  mixed: { label: 'Partly understood', tone: 'warning' },
  weak: { label: 'Needs practice', tone: 'danger' },
};

function firstSentence(text: string | null): string {
  if (!text) return '';
  const m = /^(.+?[.!?])(\s|$)/.exec(text.trim());
  const s = (m?.[1] ?? text).trim();
  return s.length > 110 ? `${s.slice(0, 109)}…` : s;
}

/**
 * One topic: number in its timeline colour, title, gist, time range (plays from there), and — for teachers — the
 * understanding signal and student questions in it. Expanding shows summary, key points, examples, key terms and
 * the linked syllabus topic. Teachers can edit any text or regenerate the topic.
 */
export function TopicCard({
  classId,
  topic,
  index,
  open,
  onToggle,
  teacher,
  questions,
  hasRecording,
  regenerating,
  onAsk,
}: {
  classId: string;
  topic: TopicView;
  index: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  teacher: boolean;
  questions: QuestionMarker[];
  hasRecording: boolean;
  regenerating: boolean;
  onAsk?: (atSec: number) => void;
}) {
  const router = useRouter();
  const player = useOptionalPlayer();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: topic.title, summary: topic.summary ?? '', points: topic.points.join('\n'), examples: topic.examples.join('\n') });
  const [saving, setSaving] = useState(false);
  const playing = !!player && player.time >= topic.startSec && player.time < topic.endSec;
  const inTopic = questions.filter((q) => q.atSec >= topic.startSec && q.atSec < topic.endSec);
  const signal = topic.signal ? SIGNAL[topic.signal] : null;
  const range = `${fmtClock(topic.startSec)}–${fmtClock(topic.endSec)}`;
  const bodyId = `topic-body-${topic.id}`;

  const save = async () => {
    setSaving(true);
    const res = await updateTopicAction({
      classId,
      topicId: topic.id,
      title: draft.title,
      summary: draft.summary,
      points: draft.points.split('\n'),
      examples: draft.examples.split('\n'),
    });
    setSaving(false);
    if (!res.ok) {
      toast.error(res.error.message);
      return;
    }
    toast.success('Topic saved');
    setEditing(false);
    router.refresh();
  };

  const regenerate = async () => {
    const res = await regenerateAction({ classId, section: topic.id });
    if (!res.ok) toast.error(res.error.message);
    else {
      toast.info('Rewriting this topic…');
      router.refresh();
    }
  };

  return (
    <article
      className={cn(
        'rounded-md border transition-colors duration-(--motion-fast)',
        playing ? 'border-accent bg-accent-soft/40' : 'border-line bg-surface',
      )}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1 p-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => onToggle(!open)}
          className="flex min-w-0 flex-1 basis-56 items-start gap-2.5 rounded-sm text-left focus-visible:focus-ring"
        >
          <span aria-hidden className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-caption font-bold text-ink-inverse', topicBg(index))}>
            {index + 1}
          </span>
          <span className="grid min-w-0 gap-0.5">
            <b className="text-small text-ink">{topic.title}</b>
            {!open && topic.summary && <span className="truncate text-caption text-ink-3">{firstSentence(topic.summary)}</span>}
          </span>
          <ChevronDown aria-hidden className={cn('ms-auto mt-1 size-4 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
        </button>
        <div className="flex flex-wrap items-center gap-1.5">
          {hasRecording && player ? (
            <Button size="sm" variant="ghost" iconLeft={<Play />} className="font-mono" onClick={() => player.seek(topic.startSec, true)} aria-label={`Play ${topic.title} from ${fmtClock(topic.startSec)}`}>
              {range}
            </Button>
          ) : (
            <span className="font-mono text-caption text-ink-3">{range}</span>
          )}
          {teacher && signal && (
            <Tooltip content={topic.teacherNote ?? signal.label}>
              <span>
                <Badge tone={signal.tone} size="sm">
                  {signal.label}
                </Badge>
              </span>
            </Tooltip>
          )}
          {inTopic.length > 0 && (
            <Badge tone="warning" size="sm" icon={<MessageCircle />}>
              {inTopic.length} question{inTopic.length === 1 ? '' : 's'}
            </Badge>
          )}
        </div>
      </div>

      {open && (
        <div id={bodyId} className="grid gap-3 border-t border-line px-3 pt-3 pb-4">
          {regenerating ? (
            <p className="text-small text-ink-3" role="status">
              Rewriting this topic…
            </p>
          ) : editing ? (
            <div className="grid gap-2">
              <Input aria-label="Topic title" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
              <Textarea aria-label="Topic summary" value={draft.summary} onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))} />
              <label className="grid gap-1 text-small">
                <span className="eyebrow">Key points (one per line)</span>
                <Textarea value={draft.points} onChange={(e) => setDraft((d) => ({ ...d, points: e.target.value }))} />
              </label>
              <label className="grid gap-1 text-small">
                <span className="eyebrow">Examples (one per line)</span>
                <Textarea minRows={2} value={draft.examples} onChange={(e) => setDraft((d) => ({ ...d, examples: e.target.value }))} />
              </label>
              <div className="flex justify-end gap-2">
                <Button size="sm" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" loading={saving} onClick={save}>
                  Save topic
                </Button>
              </div>
            </div>
          ) : (
            <>
              {topic.summary && <p className="text-body text-ink">{topic.summary}</p>}
              {topic.points.length > 0 && (
                <div className="grid gap-1">
                  <span className="eyebrow">Key points</span>
                  <ul className="ms-5 list-disc text-small text-ink-2">
                    {topic.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}
              {topic.examples.length > 0 && (
                <p className="text-small text-ink-2">
                  <b>Example used:</b> {topic.examples.join('; ')}
                </p>
              )}
              {topic.concepts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {topic.concepts.map((c) => (
                    <Tooltip key={c.term} content={c.definition}>
                      <span>
                        <Chip>{c.term}</Chip>
                      </span>
                    </Tooltip>
                  ))}
                </div>
              )}
              {teacher && topic.signal && topic.signal !== 'good' && topic.teacherNote && (
                <p className="rounded-sm bg-warning-soft px-3 py-2 text-small text-ink">{topic.teacherNote}</p>
              )}
              {inTopic.length > 0 && (
                <div className="grid gap-1">
                  <span className="eyebrow">Student questions here</span>
                  {inTopic.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      className="flex items-baseline gap-2 rounded-sm px-1 py-0.5 text-left hover:bg-surface-2 focus-visible:focus-ring"
                      onClick={() => player?.seek(q.atSec)}
                    >
                      <span className="font-mono text-caption text-ink-3">{fmtClock(q.atSec)}</span>
                      <b className="text-caption">{q.author.split(' ')[0]}</b>
                      <span className="truncate text-small text-ink-2">{q.text}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {topic.syllabusTopicName ? (
                  <Badge tone="accent" icon={<BookOpen />}>
                    {topic.syllabusTopicName}
                  </Badge>
                ) : (
                  <span />
                )}
                <div className="flex flex-wrap gap-2">
                  {teacher && (
                    <>
                      <Button size="sm" variant="ghost" iconLeft={<Pencil />} onClick={() => setEditing(true)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" iconLeft={<RefreshCw />} onClick={regenerate}>
                        Regenerate
                      </Button>
                    </>
                  )}
                  {!teacher && onAsk && hasRecording && (
                    <Button size="sm" iconLeft={<MessageCircle />} onClick={() => onAsk(topic.startSec)}>
                      Ask about this part
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </article>
  );
}
