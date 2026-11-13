import { describe, expect, it } from 'vitest';
import { isAppError } from '@/lib/errors';
import { FakeRecallProvider, fakeWebhookEvent } from './fake';
import { artifactStatusCode, parseRecallWebhook } from './schemas';
import { transcriptToSegments } from './transcript';

function clock(start: string) {
  let t = new Date(start).getTime();
  return { now: () => new Date(t), advance: (sec: number) => (t += sec * 1000) };
}

describe('FakeRecallProvider', () => {
  it('simulates the bot lifecycle over time', async () => {
    const c = clock('2026-11-14T10:00:00Z');
    const recall = new FakeRecallProvider({ now: c.now });
    const bot = await recall.createBot({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      joinAt: new Date('2026-11-14T10:10:00Z'),
      metadata: { classId: 'cls_1', teacherName: 'Priya Sharma' },
    });
    expect(bot.id).toBe('fake_bot_0001');
    expect(bot.status_changes).toEqual([]);

    c.advance(600 + 6);
    let got = await recall.getBot(bot.id);
    expect(got.status_changes.map((s) => s.code)).toEqual(['joining_call', 'in_call_recording']);
    expect(artifactStatusCode(got.recordings[0]?.status)).toBe('processing');
    expect(got.recordings[0]?.media_shortcuts?.transcript?.data?.download_url).toBeNull();

    c.advance(30);
    got = await recall.getBot(bot.id);
    expect(got.status_changes.map((s) => s.code)).toEqual([
      'joining_call',
      'in_call_recording',
      'call_ended',
      'done',
    ]);
    const url = got.recordings[0]?.media_shortcuts?.transcript?.data?.download_url;
    expect(url).toBe(`fake://transcript/${bot.id}`);
    const entries = await recall.downloadTranscript(url ?? '');
    expect(entries[0]?.participant.name).toBe('Priya Sharma');
    const segments = transcriptToSegments(entries);
    expect(segments.length).toBeGreaterThanOrEqual(10);
    expect(segments[0]).toMatchObject({ seq: 0, speakerExternalId: '100', speakerName: 'Priya Sharma' });
    expect(segments.every((s, i) => i === 0 || s.startSec >= (segments[i - 1]?.startSec ?? 0))).toBe(true);
  });

  it('advances explicitly, including fatal', async () => {
    const recall = new FakeRecallProvider();
    const bot = await recall.createBot({
      meetingUrl: 'https://zoom.us/j/123456789',
      joinAt: new Date(Date.now() + 3_600_000),
      metadata: {},
    });
    expect(recall.advance(bot.id, 'done').status_changes.map((s) => s.code)).toEqual([
      'joining_call',
      'in_call_recording',
      'call_ended',
      'done',
    ]);
    const other = await recall.createBot({ meetingUrl: 'https://zoom.us/j/123456789', metadata: {} });
    const fatal = recall.advance(other.id, 'fatal', 'bot_kicked_from_call');
    expect(fatal.status_changes.at(-1)).toMatchObject({ code: 'fatal', sub_code: 'bot_kicked_from_call' });
  });

  it('only deletes or updates bots that have not been dispatched', async () => {
    const recall = new FakeRecallProvider();
    const scheduled = await recall.createBot({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      joinAt: new Date(Date.now() + 3_600_000),
      metadata: {},
    });
    await recall.updateBot(scheduled.id, { botName: 'Renamed' });
    expect((await recall.getBot(scheduled.id)).bot_name).toBe('Renamed');
    await recall.deleteBot(scheduled.id);
    await recall.deleteBot(scheduled.id); // idempotent
    const live = await recall.createBot({ meetingUrl: 'https://meet.google.com/abc-defg-hij', metadata: {} });
    await expect(recall.deleteBot(live.id)).rejects.toSatisfy((e: unknown) => isAppError(e) && !e.retryable);
  });

  it('serves participants, events, speaker timeline and honours deleteMedia', async () => {
    const recall = new FakeRecallProvider();
    const bot = await recall.createBot({ meetingUrl: 'https://meet.google.com/abc-defg-hij', metadata: {} });
    const done = recall.advance(bot.id, 'done');
    const pe = done.recordings[0]?.media_shortcuts?.participant_events?.data;
    expect(await recall.downloadParticipants(pe?.participants_download_url ?? '')).toHaveLength(3);
    const events = await recall.downloadParticipantEvents(pe?.participant_events_download_url ?? '');
    expect(events.map((e) => e.action)).toContain('join');
    expect(
      (await recall.downloadSpeakerTimeline(pe?.speaker_timeline_download_url ?? '')).length,
    ).toBeGreaterThan(0);
    const transcriptId = done.recordings[0]?.media_shortcuts?.transcript?.id ?? '';
    expect(artifactStatusCode((await recall.getTranscript(transcriptId)).status)).toBe('done');
    await recall.deleteMedia(bot.id);
    await expect(recall.downloadParticipants(pe?.participants_download_url ?? '')).rejects.toSatisfy(
      isAppError,
    );
  });
});

describe('parseRecallWebhook', () => {
  it('parses bot status events', () => {
    const payload = fakeWebhookEvent({
      event: 'bot.fatal',
      botId: 'b1',
      subCode: 'bot_errored',
      metadata: { classId: 'cls_1' },
    });
    expect(parseRecallWebhook(payload)).toMatchObject({
      kind: 'bot_status',
      event: 'bot.fatal',
      botId: 'b1',
      code: 'fatal',
      subCode: 'bot_errored',
      metadata: { classId: 'cls_1' },
    });
  });

  it('parses artifact events', () => {
    const payload = fakeWebhookEvent({
      event: 'transcript.done',
      botId: 'b1',
      recordingId: 'r1',
      artifactId: 't1',
    });
    expect(parseRecallWebhook(payload)).toMatchObject({
      kind: 'artifact',
      artifact: 'transcript',
      status: 'done',
      botId: 'b1',
      recordingId: 'r1',
      artifactId: 't1',
    });
    const recording = parseRecallWebhook(
      fakeWebhookEvent({ event: 'recording.failed', botId: 'b1', recordingId: 'r1' }),
    );
    expect(recording).toMatchObject({
      kind: 'artifact',
      artifact: 'recording',
      status: 'failed',
      recordingId: 'r1',
    });
  });

  it('accepts unknown codes and events', () => {
    const payload = fakeWebhookEvent({ event: 'bot.something_new', botId: 'b1', code: 'something_new' });
    expect(parseRecallWebhook(payload)).toMatchObject({ kind: 'bot_status', code: 'something_new' });
    expect(parseRecallWebhook({ event: 'calendar.update', data: {} })).toEqual({
      kind: 'unknown',
      event: 'calendar.update',
    });
  });

  it('rejects non-webhook bodies', () => {
    expect(() => parseRecallWebhook({ hello: 'world' })).toThrow();
    expect(() => parseRecallWebhook(null)).toThrow();
  });
});
