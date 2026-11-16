'use client';

import { Users } from 'lucide-react';
import { InfoTip, cn } from '@/components/ui';
import { fmtClock } from '../format';
import { useOptionalPlayer } from './player-context';

/** Serializable lane (same shape as the server's `SpeakerLane`). */
export interface SpeakerLaneView {
  key: string;
  name: string;
  role: 'teacher' | 'student' | 'guest';
  talkSec: number;
  turns: [number, number][];
}

/**
 * "Who talked when": one lane per speaker under the player, the teacher first (accent) and students after (a second
 * series colour). Clicking a span plays the recording from there. Collapsible like the prototype's `sum-more`.
 */
export function SpeakerLanes({
  lanes,
  durationSec,
  defaultOpen = false,
}: {
  lanes: readonly SpeakerLaneView[];
  durationSec: number;
  defaultOpen?: boolean;
}) {
  const player = useOptionalPlayer();
  if (lanes.length === 0) return null;
  const duration = Math.max(1, player?.duration ?? durationSec);
  const total = lanes.reduce((n, l) => n + l.talkSec, 0) || 1;
  const now = player ? (player.time / duration) * 100 : null;
  return (
    <details
      data-testid="speaker-lanes"
      className="group rounded-md border border-line bg-surface px-3.5 py-2.5"
      {...(defaultOpen ? { open: true } : {})}
    >
      <summary className="flex cursor-pointer items-center gap-2 text-small font-semibold text-ink-2 [&::-webkit-details-marker]:hidden">
        <Users aria-hidden className="size-4" />
        Who talked when
        <span className="font-normal text-ink-3">
          · {lanes.length} speaker{lanes.length === 1 ? '' : 's'}
        </span>
      </summary>
      <div className="mt-3 grid gap-1.5">
        <p className="flex items-center gap-1 text-caption text-ink-3">
          Click a bar to play from there.
          <InfoTip label="Who talked when">
            Each row is one person; bars show when they were talking, from the meeting&apos;s speaker timeline. The
            teacher is shown first. The percentage is their share of all talking.
          </InfoTip>
        </p>
        {lanes.map((lane) => {
          const teacher = lane.role === 'teacher';
          return (
            <div key={lane.key} className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2.5 max-sm:grid-cols-[64px_minmax(0,1fr)]">
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-caption text-ink-2" title={lane.name}>
                  {lane.name.split(' ')[0]}
                </span>
                <span className="text-[11px] text-ink-3">
                  {teacher ? 'Teacher · ' : ''}
                  {Math.round((lane.talkSec / total) * 100)}%
                </span>
              </span>
              <div
                className="relative h-3 rounded-xs bg-surface-2"
                role="group"
                aria-label={`${lane.name}${teacher ? ' (teacher)' : ''}: talked ${Math.round(lane.talkSec / 60)} min`}
              >
                {lane.turns.map(([s, e]) => (
                  <button
                    key={s}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    title={`${lane.name.split(' ')[0]} · ${fmtClock(s)}`}
                    disabled={!player}
                    onClick={() => player?.seek(s, true)}
                    className={cn(
                      'absolute inset-y-0 min-w-[3px] rounded-[2px] hover:brightness-110',
                      teacher ? 'bg-accent' : 'bg-data-2',
                    )}
                    style={{ left: `${(s / duration) * 100}%`, width: `${((e - s) / duration) * 100}%` }}
                  />
                ))}
                {now !== null && (
                  <span aria-hidden className="pointer-events-none absolute -inset-y-0.5 w-px bg-ink" style={{ left: `${now}%` }} />
                )}
              </div>
            </div>
          );
        })}
        <div className="ms-[98px] flex justify-between font-mono text-[11px] text-ink-3 max-sm:ms-[74px]">
          <span>0:00</span>
          <span>{fmtClock(duration / 2)}</span>
          <span>{fmtClock(duration)}</span>
        </div>
        <ul className="sr-only">
          {lanes.map((l) => (
            <li key={l.key}>
              {l.name}: {l.turns.length} turns, first at {fmtClock(l.turns[0]?.[0] ?? 0)}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
