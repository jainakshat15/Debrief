import { describe, expect, it } from 'vitest';
import { buildParticipantStats } from './participants';
import {
  botCodeEffect,
  botJoinAt,
  canTransitionClass,
  canTransitionRecording,
  classStatusForRecording,
  failureMessageFor,
  isJoinFailure,
} from './status-machine';

describe('class status machine', () => {
  it('allows the normal lifecycle', () => {
    const path = ['scheduled', 'bot_joining', 'recording', 'processing', 'needs_review', 'ready'] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransitionClass(path[i] as never, path[i + 1] as never)).toBe(true);
    }
  });

  it('rejects illegal transitions', () => {
    expect(canTransitionClass('ready', 'recording')).toBe(false);
    expect(canTransitionClass('needs_review', 'bot_joining')).toBe(false);
    expect(canTransitionClass('cancelled', 'recording')).toBe(false);
    expect(canTransitionClass('recording', 'scheduled')).toBe(false);
    expect(canTransitionClass('processing', 'ready')).toBe(false);
  });

  it('lets a failed class be retried or uploaded', () => {
    expect(canTransitionClass('failed', 'bot_joining')).toBe(true);
    expect(canTransitionClass('failed', 'processing')).toBe(true);
  });
});

describe('recording status machine', () => {
  it('only moves forward (late webhooks are ignored)', () => {
    expect(canTransitionRecording('pending', 'joining')).toBe(true);
    expect(canTransitionRecording('joining', 'recording')).toBe(true);
    expect(canTransitionRecording('recording', 'joining')).toBe(false);
    expect(canTransitionRecording('processing', 'recording')).toBe(false);
    expect(canTransitionRecording('waiting_room', 'joining')).toBe(true);
  });

  it('keeps terminal states final except media recovery and deletion', () => {
    expect(canTransitionRecording('done', 'processing')).toBe(false);
    expect(canTransitionRecording('done', 'deleted')).toBe(true);
    expect(canTransitionRecording('failed', 'processing')).toBe(true);
    expect(canTransitionRecording('deleted', 'joining')).toBe(false);
    expect(canTransitionRecording('recording', 'recording')).toBe(false);
  });

  it('maps recording statuses to class statuses', () => {
    expect(classStatusForRecording('waiting_room')).toBe('bot_joining');
    expect(classStatusForRecording('recording')).toBe('recording');
    expect(classStatusForRecording('done')).toBeNull();
  });
});

describe('bot events', () => {
  it('maps Recall codes to effects', () => {
    expect(botCodeEffect('bot.joining_call')).toEqual({ kind: 'status', status: 'joining' });
    expect(botCodeEffect('in_waiting_room')).toEqual({ kind: 'status', status: 'waiting_room' });
    expect(botCodeEffect('bot.in_call_recording')).toEqual({ kind: 'status', status: 'recording' });
    expect(botCodeEffect('call_ended')).toEqual({ kind: 'call_ended' });
    expect(botCodeEffect('bot.done')).toEqual({ kind: 'done' });
    expect(botCodeEffect('bot.fatal')).toEqual({ kind: 'fatal' });
    expect(botCodeEffect('bot.breakout_room_opened')).toEqual({ kind: 'ignore' });
    expect(botCodeEffect('something_new')).toEqual({ kind: 'ignore' });
  });

  it('explains failures in plain words', () => {
    expect(failureMessageFor('timeout_exceeded_waiting_room')).toMatch(/nobody let it in/);
    expect(failureMessageFor('bot_kicked_from_waiting_room')).toMatch(/not let in/);
    expect(failureMessageFor('meeting_not_started')).toMatch(/had not started/);
    expect(failureMessageFor('unknown_code_123')).toMatch(/could not record/);
    expect(isJoinFailure('timeout_exceeded_waiting_room')).toBe(true);
    expect(isJoinFailure('bot_errored')).toBe(false);
  });

  it('joins two minutes before the start', () => {
    const start = new Date('2026-11-20T12:30:00Z');
    expect(botJoinAt(start).toISOString()).toBe('2026-11-20T12:28:00.000Z');
  });
});

describe('participant stats', () => {
  const p = (id: number, name: string, host = false) => ({ id, name, is_host: host });
  const ev = (action: string, who: ReturnType<typeof p>, t: number) => ({ action, participant: who, timestamp: { relative: t } });

  it('sums presence over join/leave pairs, open joins run to the end', () => {
    const a = p(1, 'Aarav');
    const b = p(2, 'Sneha');
    const stats = buildParticipantStats({
      participants: [a, b],
      events: [ev('join', a, 0), ev('leave', a, 100), ev('join', a, 200), ev('leave', a, 300), ev('join', b, 50)],
      speakerTimeline: [{ participant: a, start_timestamp: { relative: 10 }, end_timestamp: { relative: 40 } }],
      segments: [],
      endSec: 600,
    });
    const aa = stats.find((s) => s.externalId === '1');
    const bb = stats.find((s) => s.externalId === '2');
    expect(aa).toMatchObject({ presenceSec: 200, talkSec: 30, firstJoinedSec: 0, lastLeftSec: 300 });
    expect(bb).toMatchObject({ presenceSec: 550, talkSec: 0, lastLeftSec: 600 });
  });

  it('falls back to transcript talk time and spoken span without events', () => {
    const stats = buildParticipantStats({
      participants: [p(7, 'Riya')],
      events: [],
      speakerTimeline: [],
      segments: [
        { seq: 0, speakerExternalId: '7', speakerName: 'Riya', startSec: 10, endSec: 20, text: 'a' },
        { seq: 1, speakerExternalId: '7', speakerName: 'Riya', startSec: 50, endSec: 60, text: 'b' },
      ],
      endSec: 100,
    });
    expect(stats[0]).toMatchObject({ talkSec: 20, presenceSec: 50, firstJoinedSec: 10 });
  });
});
