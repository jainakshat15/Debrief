import type { ClassStatus } from '@/db/schema';
import type { RecordingStatus } from '@/db/schema';

/**
 * Pure state machines for a class and its recording (no I/O, unit tested).
 *
 * Class:     scheduled → bot_joining → recording → processing → needs_review → ready
 *            any active state → failed | cancelled;  failed → scheduled | bot_joining | processing (retry / upload)
 * Recording: pending → joining → waiting_room → recording → processing → done;  any active → failed | deleted
 *
 * Webhooks can arrive late, twice or out of order, so transitions only ever move forward: a `bot.joining_call`
 * that arrives after `bot.in_call_recording` is ignored instead of moving the class backwards.
 */

const CLASS_NEXT: Record<ClassStatus, readonly ClassStatus[]> = {
  scheduled: ['bot_joining', 'recording', 'processing', 'failed', 'cancelled'],
  bot_joining: ['recording', 'processing', 'failed', 'cancelled', 'scheduled'],
  recording: ['processing', 'failed'],
  processing: ['needs_review', 'failed'],
  needs_review: ['ready', 'processing'],
  ready: ['processing', 'needs_review'],
  failed: ['scheduled', 'bot_joining', 'processing'],
  cancelled: ['scheduled'],
};

export function canTransitionClass(from: ClassStatus, to: ClassStatus): boolean {
  return from === to || CLASS_NEXT[from].includes(to);
}

const RECORDING_RANK: Record<RecordingStatus, number> = {
  pending: 0,
  joining: 1,
  waiting_room: 2,
  recording: 3,
  processing: 4,
  done: 5,
  failed: 6,
  deleted: 7,
};

const RECORDING_TERMINAL: ReadonlySet<RecordingStatus> = new Set(['done', 'failed', 'deleted']);

export function isRecordingTerminal(status: RecordingStatus): boolean {
  return RECORDING_TERMINAL.has(status);
}

/**
 * Whether a recording may move `from` → `to`. Forward only; `waiting_room` ↔ `joining` both count as "joining";
 * terminal states are final except `failed → processing` (Recall recovers media after a mid-call fatal error) and
 * `processing → done/failed`.
 */
export function canTransitionRecording(from: RecordingStatus, to: RecordingStatus): boolean {
  if (from === to) return false;
  if (from === 'deleted') return false;
  if (from === 'done') return to === 'deleted';
  if (from === 'failed') return to === 'processing' || to === 'deleted';
  if (to === 'failed' || to === 'deleted') return true;
  if (from === 'waiting_room' && to === 'joining') return true;
  return RECORDING_RANK[to] > RECORDING_RANK[from];
}

/** The class status that mirrors a recording status (null = leave the class as it is). */
export function classStatusForRecording(status: RecordingStatus): ClassStatus | null {
  switch (status) {
    case 'joining':
    case 'waiting_room':
      return 'bot_joining';
    case 'recording':
      return 'recording';
    case 'processing':
      return 'processing';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}

/** What a Recall bot status code means for our recording. */
export type BotEventEffect =
  | { kind: 'status'; status: RecordingStatus }
  | { kind: 'call_ended' }
  | { kind: 'done' }
  | { kind: 'fatal' }
  | { kind: 'note' }
  | { kind: 'ignore' };

/** Maps a bot status code (`joining_call`, `in_call_recording`, … or `bot.<code>` events) to an effect. */
export function botCodeEffect(rawCode: string): BotEventEffect {
  const code = rawCode.startsWith('bot.') ? rawCode.slice(4) : rawCode;
  switch (code) {
    case 'ready':
      return { kind: 'ignore' };
    case 'joining_call':
    case 'in_call_not_recording':
    case 'recording_permission_allowed':
      return { kind: 'status', status: 'joining' };
    case 'in_waiting_room':
      return { kind: 'status', status: 'waiting_room' };
    case 'in_call_recording':
      return { kind: 'status', status: 'recording' };
    case 'recording_permission_denied':
      return { kind: 'note' };
    case 'call_ended':
      return { kind: 'call_ended' };
    case 'done':
      return { kind: 'done' };
    case 'fatal':
      return { kind: 'fatal' };
    default:
      return { kind: 'ignore' };
  }
}

/**
 * Plain-language reason for a failure, from Recall's sub codes (docs.recall.ai/docs/sub-codes).
 * Sub codes are an open set; unknown ones fall back to a generic message.
 */
export function failureMessageFor(subCode: string | null, code = 'fatal'): string {
  const s = subCode ?? '';
  if (s === 'timeout_exceeded_waiting_room' || s === 'call_ended_by_platform_waiting_room_timeout') {
    return 'The bot waited in the waiting room but nobody let it in.';
  }
  if (s === 'bot_kicked_from_waiting_room') return 'The bot was not let in from the waiting room.';
  if (s === 'bot_kicked_from_call') return 'The bot was removed from the meeting.';
  if (s === 'meeting_not_started') return 'The meeting had not started when the bot tried to join.';
  if (s === 'timeout_exceeded_noone_joined') return 'Nobody joined the meeting, so the bot left.';
  if (s === 'meeting_ended') return 'The meeting had already ended.';
  if (s === 'meeting_not_found' || s === 'meeting_link_invalid' || s === 'meeting_link_expired') {
    return 'The meeting link does not work. Check it and try again.';
  }
  if (s === 'meeting_password_incorrect') return 'The meeting password in the link is wrong.';
  if (s === 'meeting_locked') return 'The meeting was locked, so the bot could not join.';
  if (s === 'meeting_full') return 'The meeting was full, so the bot could not join.';
  if (s === 'meeting_requires_registration' || s === 'zoom_registration_required') {
    return 'The meeting needs registration, so the bot could not join.';
  }
  if (s === 'meeting_requires_sign_in' || s === 'zoom_anonymous_join_not_allowed') {
    return 'The meeting only lets signed-in people join. Allow guests to join and try again.';
  }
  if (s === 'google_meet_knocking_disabled') {
    return 'Your Meet settings stop guests asking to join. Allow it and try again.';
  }
  if (s === 'google_meet_organisation_restricted') return 'The meeting only allows people from your organisation.';
  if (s === 'timeout_exceeded_in_call_not_recording' || code === 'recording_permission_denied') {
    return 'The bot was not allowed to record the meeting.';
  }
  if (s.startsWith('zoom_local_recording')) return 'The host did not allow the bot to record on Zoom.';
  if (s === 'failed_to_launch_in_time' || s === 'bot_errored') {
    return 'The recording bot had a problem joining. Try again.';
  }
  return 'The bot could not record this class.';
}

/** True when the failure is about getting into the meeting (offer "Try again / upload instead"). */
export function isJoinFailure(subCode: string | null): boolean {
  return (
    !!subCode &&
    /waiting_room|kicked|meeting_not_started|noone_joined|meeting_|knocking|sign_in|registration|not_recording/.test(
      subCode,
    )
  );
}

/** When the bot should join: a few minutes before the class starts. */
export const BOT_LEAD_MS = 2 * 60_000;
/** Recall: bots more than 10 minutes ahead are "scheduled" (guaranteed); updates must stay outside that window. */
export const RECALL_SCHEDULE_WINDOW_MS = 10 * 60_000;

export function botJoinAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - BOT_LEAD_MS);
}
