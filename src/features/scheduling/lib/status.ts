import type { ClassStatus } from '@/db/schema/classes';

/**
 * Class lifecycle (pure). `markClassStatus` (server) enforces these transitions for every feature.
 *
 *   scheduled → bot_joining → recording → processing → needs_review → ready
 *   scheduled → processing (upload / link)            any active → failed
 *   scheduled → cancelled | completed (no recording)  failed → processing (retry) | scheduled (re-arm)
 */
export const CLASS_TRANSITIONS: Readonly<Record<ClassStatus, readonly ClassStatus[]>> = {
  scheduled: ['bot_joining', 'recording', 'processing', 'cancelled', 'completed', 'failed'],
  bot_joining: ['recording', 'processing', 'failed', 'scheduled', 'completed', 'cancelled'],
  recording: ['processing', 'failed'],
  processing: ['needs_review', 'failed'],
  needs_review: ['ready', 'processing', 'failed'],
  ready: ['processing', 'needs_review'],
  failed: ['processing', 'scheduled', 'bot_joining', 'completed'],
  cancelled: ['scheduled'],
  completed: ['processing'],
};

export function canTransition(from: ClassStatus, to: ClassStatus): boolean {
  return from === to || CLASS_TRANSITIONS[from].includes(to);
}

/** Groups the list filters use. */
export type ClassPhase = 'upcoming' | 'live' | 'to_review' | 'past' | 'cancelled';

export function classPhase(status: ClassStatus, startsAt: Date, durationMin: number, now = new Date()): ClassPhase {
  if (status === 'cancelled') return 'cancelled';
  if (status === 'bot_joining' || status === 'recording' || status === 'processing') return 'live';
  if (status === 'needs_review') return 'to_review';
  if (status === 'scheduled') {
    const end = startsAt.getTime() + durationMin * 60_000;
    return end > now.getTime() ? 'upcoming' : 'past';
  }
  return 'past';
}

/** Students can join from 10 minutes before the start until the end. */
export const JOIN_EARLY_MIN = 10;

export function joinWindow(startsAt: Date, durationMin: number, now = new Date()) {
  const opens = startsAt.getTime() - JOIN_EARLY_MIN * 60_000;
  const closes = startsAt.getTime() + durationMin * 60_000;
  const t = now.getTime();
  return { open: t >= opens && t < closes, opensAt: new Date(opens), closesAt: new Date(closes), ended: t >= closes };
}

export const MEETING_PLATFORM_LABEL = {
  google_meet: 'Google Meet',
  zoom: 'Zoom',
  teams: 'Microsoft Teams',
  webex: 'Webex',
  other: 'Other link',
} as const;
