import type {
  RecallParticipant,
  RecallParticipantEvent,
  RecallSpeakerTimelineEntry,
  TranscriptSegment,
} from '@/lib/recall';

/** One person seen in the meeting, with presence and talk time worked out from Recall's data. */
export interface ParticipantStats {
  externalId: string;
  name: string | null;
  email: string | null;
  isHost: boolean;
  platform: string | null;
  firstJoinedSec: number | null;
  lastLeftSec: number | null;
  presenceSec: number;
  talkSec: number;
}

/**
 * Builds per-participant stats (pure).
 *
 * - presence: sum of join→leave intervals from participant events; a join without a leave runs to `endSec`
 *   (people still in the call when the bot left). Without any events, a participant who spoke counts as present
 *   from their first to their last word.
 * - talk time: speaker timeline when present, else transcript segment durations.
 */
export function buildParticipantStats(input: {
  participants: readonly RecallParticipant[];
  events: readonly RecallParticipantEvent[];
  speakerTimeline: readonly RecallSpeakerTimelineEntry[];
  segments: readonly TranscriptSegment[];
  endSec: number;
}): ParticipantStats[] {
  const byId = new Map<string, ParticipantStats>();
  const ensure = (p: RecallParticipant): ParticipantStats => {
    const id = String(p.id);
    let s = byId.get(id);
    if (!s) {
      s = {
        externalId: id,
        name: p.name ?? null,
        email: p.email ?? emailFromExtra(p.extra_data),
        isHost: p.is_host ?? false,
        platform: p.platform ?? null,
        firstJoinedSec: null,
        lastLeftSec: null,
        presenceSec: 0,
        talkSec: 0,
      };
      byId.set(id, s);
    } else {
      s.name ??= p.name ?? null;
      s.email ??= p.email ?? emailFromExtra(p.extra_data);
      if (p.is_host) s.isHost = true;
    }
    return s;
  };

  for (const p of input.participants) ensure(p);

  const sorted = [...input.events].sort((a, b) => a.timestamp.relative - b.timestamp.relative);
  const openSince = new Map<string, number>();
  for (const ev of sorted) {
    const s = ensure(ev.participant);
    const t = Math.max(0, ev.timestamp.relative);
    if (ev.action === 'join') {
      if (!openSince.has(s.externalId)) openSince.set(s.externalId, t);
      if (s.firstJoinedSec === null || t < s.firstJoinedSec) s.firstJoinedSec = t;
    } else if (ev.action === 'leave') {
      const since = openSince.get(s.externalId);
      if (since !== undefined) {
        s.presenceSec += Math.max(0, t - since);
        openSince.delete(s.externalId);
      }
      s.lastLeftSec = Math.max(s.lastLeftSec ?? 0, t);
    }
  }
  for (const [id, since] of openSince) {
    const s = byId.get(id);
    if (!s) continue;
    s.presenceSec += Math.max(0, input.endSec - since);
    s.lastLeftSec = Math.max(s.lastLeftSec ?? 0, input.endSec);
  }

  if (input.speakerTimeline.length > 0) {
    for (const entry of input.speakerTimeline) {
      const s = ensure(entry.participant);
      const start = entry.start_timestamp.relative;
      const end = entry.end_timestamp?.relative ?? start;
      s.talkSec += Math.max(0, end - start);
    }
  } else {
    for (const seg of input.segments) {
      const s = byId.get(seg.speakerExternalId);
      if (s) s.talkSec += Math.max(0, seg.endSec - seg.startSec);
    }
  }

  const hasEvents = sorted.length > 0;
  for (const s of byId.values()) {
    if (!hasEvents) {
      const mine = input.segments.filter((seg) => seg.speakerExternalId === s.externalId);
      const first = mine[0];
      const last = mine[mine.length - 1];
      if (first && last) {
        s.firstJoinedSec = first.startSec;
        s.lastLeftSec = last.endSec;
        s.presenceSec = Math.max(0, last.endSec - first.startSec);
      }
    }
    s.presenceSec = Math.round(s.presenceSec);
    s.talkSec = Math.round(s.talkSec);
  }
  return [...byId.values()];
}

function emailFromExtra(extra: unknown): string | null {
  if (!extra || typeof extra !== 'object') return null;
  for (const value of Object.values(extra as Record<string, unknown>)) {
    if (value && typeof value === 'object') {
      const nested = value as Record<string, unknown>;
      const email = nested.email ?? nested.user_email;
      if (typeof email === 'string' && email.includes('@')) return email;
    }
  }
  const direct = (extra as Record<string, unknown>).email;
  return typeof direct === 'string' && direct.includes('@') ? direct : null;
}
