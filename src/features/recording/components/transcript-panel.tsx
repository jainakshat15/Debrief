'use client';

import { Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Avatar, Button, EmptyState, SearchInput, Select, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { fmtClock } from '../format';
import { segmentIndexAt, topicIndexAt, type PlayerSegment, type PlayerTopic } from './media-player';
import { useOptionalPlayer } from './player-context';

export interface TranscriptLine extends PlayerSegment {
  id: string;
}

const ALL = '__all__';

function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  let at = lower.indexOf(needle);
  while (at >= 0) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(
      <mark key={at} className="rounded-xs bg-warning-soft px-0.5 text-ink">
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

/**
 * Searchable transcript with a speaker filter. Clicking a line plays the recording from there; the line being
 * played is highlighted and kept in view while playing. Topic headings split the transcript when topics exist.
 */
export function TranscriptPanel({
  lines,
  topics = [],
  copyable = false,
  maxHeight = '60vh',
  lineAction,
  lineBelow,
  scrollToId,
  hint,
}: {
  /** Optional content under a line (e.g. its comment thread). */
  lineBelow?: (line: TranscriptLine) => ReactNode;
  /** Scrolls this line into view when it changes (e.g. a comment marker was clicked). */
  scrollToId?: string | null;
  /** Replaces the "Click a line to play it" hint. */
  hint?: string;
  lines: readonly TranscriptLine[];
  topics?: readonly PlayerTopic[];
  copyable?: boolean;
  maxHeight?: string;
  /** Optional per-line action (e.g. "Ask about this line"). */
  lineAction?: (line: TranscriptLine) => ReactNode;
}) {
  const player = useOptionalPlayer();
  const [q, setQ] = useState('');
  const [speaker, setSpeaker] = useState(ALL);
  const listRef = useRef<HTMLDivElement | null>(null);

  const speakerOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of lines) if (!seen.has(l.speakerKey)) seen.set(l.speakerKey, l.speaker);
    return [
      { value: ALL, label: 'Everyone' },
      ...[...seen].map(([value, label]) => ({ value, label })),
    ];
  }, [lines]);

  const query = q.trim();
  const visible = useMemo(
    () =>
      lines.filter(
        (l) =>
          (speaker === ALL || l.speakerKey === speaker) &&
          (!query || `${l.text} ${l.speaker}`.toLowerCase().includes(query.toLowerCase())),
      ),
    [lines, speaker, query],
  );
  const withHeads = useMemo(() => {
    const idx = visible.map((l) => (topics.length ? topicIndexAt(topics, l.startSec) : -1));
    return visible.map((l, i) => {
      const ti = idx[i] ?? -1;
      const prev = i > 0 ? (idx[i - 1] ?? -2) : -2;
      const head = ti !== prev && ti >= 0 && !query ? { index: ti, title: topics[ti]?.title ?? '' } : null;
      return { l, head };
    });
  }, [visible, topics, query]);
  const current = player ? segmentIndexAt(lines, player.time) : -1;
  const currentId = current >= 0 ? lines[current]?.id : undefined;

  useEffect(() => {
    if (!player?.playing || !currentId) return;
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-line="${currentId}"]`);
    if (!list || !el || list.scrollHeight <= list.clientHeight + 4) return;
    const d = el.offsetTop - list.scrollTop;
    if (d < 40 || d > list.clientHeight - 60) list.scrollTop = el.offsetTop - 60;
  }, [currentId, player?.playing]);

  useEffect(() => {
    if (!scrollToId) return;
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-line="${scrollToId}"]`);
    if (list && el) list.scrollTop = Math.max(0, el.offsetTop - 60);
  }, [scrollToId]);

  const copy = async () => {
    const text = lines.map((l) => `[${fmtClock(l.startSec)}] ${l.speaker}: ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Transcript copied');
    } catch {
      toast.warning("Copy is blocked here. Select the text instead.");
    }
  };

  if (lines.length === 0) {
    return <EmptyState size="compact" title="No transcript yet" description="The transcript appears here once the recording is processed." />;
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          className="min-w-0 flex-1 basis-48"
          value={q}
          onValueChange={setQ}
          placeholder="Search the transcript"
          label="Search the transcript"
        />
        <Select
          className="w-auto min-w-36 max-sm:flex-1"
          aria-label="Speaker"
          options={speakerOptions}
          value={speaker}
          onValueChange={setSpeaker}
        />
        {copyable && (
          <Button size="sm" variant="ghost" iconLeft={<Copy />} onClick={copy}>
            Copy
          </Button>
        )}
      </div>
      <p className="text-caption text-ink-3" aria-live="polite">
        {query || speaker !== ALL
          ? `${visible.length} line${visible.length === 1 ? '' : 's'} match`
          : hint
            ? hint
            : player
            ? 'Click a line to play it from there.'
            : `${lines.length} lines`}
      </p>
      <div ref={listRef} className="relative grid content-start gap-0.5 overflow-y-auto pr-1" style={{ maxHeight }}>
        {visible.length === 0 && (
          <p className="py-6 text-center text-small text-ink-3">No lines mention “{query}”.</p>
        )}
        {withHeads.map(({ l, head }) => {
          const on = l.id === currentId;
          return (
            <div key={l.id}>
              {head && (
                <p className="eyebrow mt-3 mb-1 px-2">
                  {head.index + 1}. {head.title}
                </p>
              )}
              <div
                data-line={l.id}
                className={cn(
                  'group flex gap-2.5 rounded-md px-2 py-2 transition-colors duration-(--motion-fast)',
                  on ? 'bg-accent-soft' : 'hover:bg-surface-2',
                )}
              >
                <Avatar name={l.speaker} size="sm" decorative />
                <button
                  type="button"
                  className="grid min-w-0 flex-1 gap-0.5 text-left focus-visible:focus-ring-inset rounded-sm"
                  onClick={() => player?.seek(l.startSec, true)}
                  disabled={!player}
                  aria-label={`${l.speaker} at ${fmtClock(l.startSec)}: play from here`}
                >
                  <span className="flex items-baseline gap-2 text-small">
                    <b className="text-ink">{l.speaker}</b>
                    <span className="font-mono text-caption text-ink-3">{fmtClock(l.startSec)}</span>
                  </span>
                  <span className="text-small text-ink-2">{highlight(l.text, query)}</span>
                </button>
                {lineAction && <span className="shrink-0 self-start">{lineAction(l)}</span>}
              </div>
              {lineBelow?.(l)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
