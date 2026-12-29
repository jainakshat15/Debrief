'use client';

import { MessageCircle, Pause, Play } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Avatar, Badge, Button, IconButton, InfoTip, cn } from '@/components/ui';
import { fmtClock, topicBg } from '../format';
import { usePlayer } from './player-context';

export interface PlayerSegment {
  startSec: number;
  endSec: number;
  speaker: string;
  speakerKey: string;
  text: string;
}

export interface PlayerTopic {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
}

export interface PlayerMarker {
  id: string;
  atSec: number;
  kind: 'question' | 'moment';
  label: string;
}

export interface MediaPlayerProps {
  src: string | null;
  mimeType?: string | null;
  segments: readonly PlayerSegment[];
  /** Topic timeline. Empty = one plain progress bar. */
  topics?: readonly PlayerTopic[];
  markers?: readonly PlayerMarker[];
  onMarkerClick?: (marker: PlayerMarker) => void;
  /** e.g. "Google Meet · recorded by bot" */
  stageLabel?: string;
  /** Extra controls on the right of the control row (student "Ask about 12:34"). */
  actions?: ReactNode;
  className?: string;
}

export function topicIndexAt(topics: readonly PlayerTopic[], t: number): number {
  let idx = topics.findIndex((x) => t >= x.startSec && t < x.endSec);
  const last = topics[topics.length - 1];
  if (idx < 0 && last && t >= last.startSec) idx = topics.length - 1;
  return idx;
}

export function segmentIndexAt(segments: readonly { startSec: number }[], t: number): number {
  let idx = -1;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s && s.startSec <= t) idx = i;
    else break;
  }
  return idx;
}

/**
 * The recording player: video (or a transcript-driven stage when there is no media file), a scrubber with the
 * coloured topic timeline and question markers, and play / time / now-playing / speed controls.
 * Keyboard: the timeline is a slider (←/→ 10 s, Shift 60 s, PageUp/PageDown previous/next topic, Home/End,
 * Space/Enter play/pause).
 */
export function MediaPlayer({
  src,
  mimeType,
  segments,
  topics = [],
  markers = [],
  onMarkerClick,
  stageLabel,
  actions,
  className,
}: MediaPlayerProps) {
  const {
    time,
    duration,
    playing,
    speed,
    hasMedia,
    seek,
    toggle,
    cycleSpeed,
    videoRef,
    onVideoTime,
    onVideoPlaying,
    onVideoDuration,
  } = usePlayer();
  const [hover, setHover] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);

  const speakers = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of segments) if (!seen.has(s.speakerKey)) seen.set(s.speakerKey, s.speaker);
    return [...seen].slice(0, 6).map(([key, name]) => ({ key, name }));
  }, [segments]);
  const lineIdx = segmentIndexAt(segments, time);
  const line = lineIdx >= 0 ? segments[lineIdx] : undefined;
  const showLine = line && time <= line.endSec + 3 ? line : undefined;
  const ti = topicIndexAt(topics, time);
  const nowTopic = ti >= 0 ? topics[ti] : undefined;
  const pct = (time / duration) * 100;

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width) return null;
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration;
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 60 : 10;
    const starts = topics.map((x) => x.startSec);
    let t = time;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') t += step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') t -= step;
    else if (e.key === 'Home') t = 0;
    else if (e.key === 'End') t = duration;
    else if (e.key === 'PageDown') t = starts.find((s) => s > time + 0.5) ?? duration;
    else if (e.key === 'PageUp') t = starts.filter((s) => s < time - 2).pop() ?? 0;
    else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggle();
      return;
    } else return;
    e.preventDefault();
    seek(t);
  };

  const hoverTopic = hover !== null ? topics[topicIndexAt(topics, hover)] : undefined;

  return (
    <div data-slot="media-player" className={cn('grid gap-3', className)}>
      <div data-theme="dark" className="relative overflow-hidden rounded-lg bg-bg text-ink">
        {src ? (
          <video
            ref={videoRef}
            className="aspect-video w-full bg-bg"
            preload="metadata"
            playsInline
            onTimeUpdate={(e) => onVideoTime(e.currentTarget.currentTime)}
            onPlay={() => onVideoPlaying(true)}
            onPause={() => onVideoPlaying(false)}
            onEnded={() => onVideoPlaying(false)}
            onLoadedMetadata={(e) => onVideoDuration(e.currentTarget.duration)}
            onClick={() => toggle()}
          >
            <source src={src} type={mimeType ?? undefined} onError={() => setBroken(true)} />
          </video>
        ) : (
          <div className="grid aspect-video w-full grid-rows-[1fr_auto] gap-2 p-4 pt-10 max-sm:aspect-auto max-sm:min-h-56 max-sm:p-3 max-sm:pt-10">
            <div
              className={cn(
                'grid content-center gap-3',
                speakers.length > 2 ? 'grid-cols-3' : 'grid-cols-2',
                speakers.length > 3 && 'max-sm:grid-cols-3',
              )}
            >
              {speakers.map((s) => (
                <div
                  key={s.key}
                  className={cn(
                    'grid justify-items-center gap-1 rounded-md p-2 transition-colors duration-(--motion-fast)',
                    showLine?.speakerKey === s.key && playing ? 'bg-accent/30 ring-2 ring-accent' : 'bg-surface-2',
                  )}
                >
                  <Avatar name={s.name} size="md" decorative />
                  <span className="max-w-full truncate text-caption">{s.name}</span>
                </div>
              ))}
            </div>
            <p className="min-h-[2.8em] text-small text-pretty max-sm:text-caption" aria-live="off">
              {showLine ? (
                <>
                  <b>{showLine.speaker}</b> {showLine.text}
                </>
              ) : null}
            </p>
          </div>
        )}
        {broken && (
          <p role="alert" className="absolute inset-0 grid place-items-center bg-bg p-6 text-center text-small text-pretty">
            This video can’t be played right now. It may have been moved or deleted. Reload the page to try again.
          </p>
        )}
        {stageLabel && (
          <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-surface/80 px-2 py-0.5 text-caption">
            {stageLabel}
          </span>
        )}
      </div>

      <div className="grid gap-1">
        {markers.length > 0 && (
          <div className="relative h-6" aria-label="Questions on the timeline">
            {markers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onMarkerClick?.(m)}
                title={`${fmtClock(m.atSec)} · ${m.label}`}
                aria-label={`${m.kind === 'question' ? 'Question' : 'Comment'} at ${fmtClock(m.atSec)}: ${m.label}`}
                className={cn(
                  'absolute top-0 grid size-6 -translate-x-1/2 place-items-center rounded-full border border-line bg-surface text-ink-2 shadow-xs focus-visible:focus-ring [&_svg]:size-3.5',
                  m.kind === 'question' ? 'text-warning' : 'text-accent-ink',
                )}
                style={{ left: `${(m.atSec / duration) * 100}%` }}
              >
                {m.kind === 'question' ? <MessageCircle aria-hidden /> : <span aria-hidden className="size-2 rounded-full bg-accent" />}
              </button>
            ))}
          </div>
        )}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Seek in the recording"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${fmtClock(time)}${nowTopic ? `, topic ${ti + 1}: ${nowTopic.title}` : ''}`}
          onKeyDown={onKey}
          onPointerDown={(e) => {
            const t = fromPointer(e);
            if (t !== null) seek(t);
          }}
          onPointerMove={(e) => setHover(fromPointer(e))}
          onPointerLeave={() => setHover(null)}
          className="relative h-4 cursor-pointer rounded-full focus-visible:focus-ring"
        >
          <div className="absolute inset-y-1 right-0 left-0 overflow-hidden rounded-full bg-surface-2">
            {topics.length > 0 ? (
              topics.map((t, i) => {
                const left = (t.startSec / duration) * 100;
                const width = Math.max(0.5, ((t.endSec - t.startSec) / duration) * 100);
                const fill = Math.max(0, Math.min(100, ((pct - left) / width) * 100));
                const lit = hoverTopic?.id === t.id || i === ti;
                return (
                  <span
                    key={t.id}
                    className={cn('absolute inset-y-0 border-r border-surface', lit ? 'opacity-100' : 'opacity-55')}
                    style={{ left: `${left}%`, width: `${width}%` }}
                  >
                    <span className={cn('absolute inset-0 opacity-35', topicBg(i))} />
                    <span className={cn('absolute inset-y-0 left-0', topicBg(i))} style={{ width: `${fill}%` }} />
                  </span>
                );
              })
            ) : (
              <span className="absolute inset-y-0 left-0 bg-accent" style={{ width: `${pct}%` }} />
            )}
          </div>
          <span
            aria-hidden
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink shadow-sm"
            style={{ left: `${pct}%` }}
          />
          {hover !== null && (
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-6 z-(--z-popover) grid -translate-x-1/2 gap-0.5 rounded-md bg-ink px-2 py-1 text-caption whitespace-nowrap text-ink-inverse shadow-md"
              style={{ left: `${Math.max(8, Math.min(92, (hover / duration) * 100))}%` }}
            >
              {hoverTopic && (
                <b>
                  {topics.indexOf(hoverTopic) + 1}. {hoverTopic.title}{' '}
                  <span className="font-mono font-normal">
                    {fmtClock(hoverTopic.startSec)}–{fmtClock(hoverTopic.endSec)}
                  </span>
                </b>
              )}
              <span className="font-mono">{fmtClock(hover)}</span>
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <IconButton
          label={playing ? 'Pause' : 'Play'}
          icon={playing ? <Pause /> : <Play />}
          variant="primary"
          onClick={() => toggle()}
        />
        <span className="font-mono text-small tabular-nums text-ink-2">
          {fmtClock(time)} / {fmtClock(duration)}
        </span>
        {markers.length > 0 && (
          <InfoTip label="Timeline marks">
            Marks above the timeline: a speech bubble is a student question about that moment
            {markers.some((m) => m.kind === 'moment') ? ', a dot is a comment on the transcript' : ''}. Click one to open it.
          </InfoTip>
        )}
        {nowTopic && (
          <span className="flex min-w-0 items-center gap-1.5 text-small text-ink-2">
            <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', topicBg(ti))} />
            <span className="truncate">
              {ti + 1}. {nowTopic.title}
            </span>
          </span>
        )}
        <span className="ms-auto flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => cycleSpeed()} aria-label={`Playback speed ${speed}×`}>
            {speed}×
          </Button>
          {!hasMedia && (
            <Badge tone="neutral" size="sm">
              Transcript replay
            </Badge>
          )}
          {actions}
        </span>
      </div>
    </div>
  );
}
