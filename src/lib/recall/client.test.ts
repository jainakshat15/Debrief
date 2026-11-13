import { describe, expect, it, vi } from 'vitest';
import { isAppError } from '@/lib/errors';
import { RecallClient, buildCreateBotBody, isRecallNotFound, parseRetryAfter } from './client';

const botJson = {
  id: 'bot_123',
  meeting_url: { meeting_id: 'abc-defg-hij', platform: 'google_meet' },
  join_at: '2026-11-14T12:00:00Z',
  metadata: { classId: 'cls_1' },
  status_changes: [
    { code: 'joining_call', message: null, created_at: '2026-11-14T12:00:01Z', sub_code: null },
  ],
  recordings: [],
  some_new_field: true,
};

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeClient(responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  });
  const sleep = vi.fn(async () => undefined);
  const client = new RecallClient({
    apiKey: 'test-key',
    baseUrl: 'https://us-east-1.recall.ai/',
    fetch: fetchMock,
    sleep,
    maxRetries: 2,
    defaultBotName: 'Debrief Notetaker',
  });
  return { client, fetchMock, sleep };
}

async function caught(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected rejection');
}

describe('RecallClient request mapping', () => {
  it('creates a bot with the documented body and Token auth', async () => {
    const { client, fetchMock } = makeClient([json(201, botJson)]);
    const joinAt = new Date('2026-11-14T12:00:00Z');
    const bot = await client.createBot({
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      joinAt,
      metadata: { classId: 'cls_1', orgId: 'org_1' },
      retentionHours: 168,
    });
    expect(bot.id).toBe('bot_123');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://us-east-1.recall.ai/api/v1/bot/');
    expect(init?.method).toBe('POST');
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe('Token test-key');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({
      meeting_url: 'https://meet.google.com/abc-defg-hij',
      bot_name: 'Debrief Notetaker',
      join_at: '2026-11-14T12:00:00.000Z',
      metadata: { classId: 'cls_1', orgId: 'org_1' },
      recording_config: {
        transcript: { provider: { recallai_streaming: { mode: 'prioritize_accuracy' } } },
        video_mixed_mp4: {},
        participant_events: {},
        meeting_metadata: {},
        retention: { type: 'timed', hours: 168 },
      },
    });
  });

  it('maps 507 on create to a retryable EXTERNAL_SERVICE error and does not retry', async () => {
    const { client, fetchMock } = makeClient([json(507, { detail: 'no bots' })]);
    const error = await caught(
      client.createBot({ meetingUrl: 'https://meet.google.com/abc-defg-hij', metadata: {} }),
    );
    expect(isAppError(error) && error.code).toBe('EXTERNAL_SERVICE');
    expect(isAppError(error) && error.retryable).toBe(true);
    expect(isAppError(error) && error.retryAfterSec).toBe(30);
    expect(isAppError(error) && error.provider).toBe('recall');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries GET on 503 and honours Retry-After', async () => {
    const { client, fetchMock, sleep } = makeClient([
      json(503, { detail: 'down' }, { 'Retry-After': '2' }),
      json(200, botJson),
    ]);
    const bot = await client.getBot('bot_123');
    expect(bot.status_changes[0]?.code).toBe('joining_call');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://us-east-1.recall.ai/api/v1/bot/bot_123/');
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('gives up after maxRetries', async () => {
    const { client, fetchMock } = makeClient([json(500, {}), json(500, {}), json(500, {})]);
    const error = await caught(client.getBot('bot_123'));
    expect(isAppError(error) && error.retryable).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('maps 400 to a non-retryable error with a safe message', async () => {
    const { client } = makeClient([json(400, { code: 'invalid_meeting_url', detail: 'bad url' })]);
    const error = await caught(client.createBot({ meetingUrl: 'https://example.com', metadata: {} }));
    expect(isAppError(error) && error.retryable).toBe(false);
    expect(isAppError(error) && error.message).not.toContain('test-key');
  });

  it('treats 404 on delete as already deleted', async () => {
    const { client, fetchMock } = makeClient([json(404, { detail: 'Not found' })]);
    await expect(client.deleteBot('gone')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('DELETE');
  });

  it('exposes 404 on get through isRecallNotFound', async () => {
    const { client } = makeClient([json(404, { detail: 'Not found' })]);
    const error = await caught(client.getBot('gone'));
    expect(isRecallNotFound(error)).toBe(true);
  });

  it('downloads without the Authorization header and refuses non-https URLs', async () => {
    const transcript = [
      {
        participant: {
          id: 1,
          name: 'Host',
          is_host: true,
          platform: 'desktop',
          extra_data: null,
          email: null,
        },
        language_code: 'en',
        words: [
          {
            text: 'Hello',
            start_timestamp: { relative: 1, absolute: null },
            end_timestamp: { relative: 1.5, absolute: null },
          },
        ],
      },
    ];
    const { client, fetchMock } = makeClient([json(200, transcript)]);
    const entries = await client.downloadTranscript('https://bucket.s3.amazonaws.com/t.json?sig=1');
    expect(entries[0]?.words[0]?.text).toBe('Hello');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBeNull();
    const error = await caught(client.downloadTranscript('http://insecure/t.json'));
    expect(isAppError(error) && error.code).toBe('EXTERNAL_SERVICE');
  });

  it('rejects unexpected response shapes', async () => {
    const { client } = makeClient([json(200, { nope: true })]);
    const error = await caught(client.getBot('bot_123'));
    expect(isAppError(error) && error.code).toBe('EXTERNAL_SERVICE');
  });

  it('sends PATCH for scheduled bot updates and leave_call/delete_media posts', async () => {
    const { client, fetchMock } = makeClient([json(200, botJson), json(200, {}), json(200, {})]);
    await client.updateBot('bot_123', { botName: 'New name' });
    await client.leaveCall('bot_123');
    await client.deleteMedia('bot_123');
    expect(fetchMock.mock.calls.map((c) => [c[1]?.method, String(c[0])])).toEqual([
      ['PATCH', 'https://us-east-1.recall.ai/api/v1/bot/bot_123/'],
      ['POST', 'https://us-east-1.recall.ai/api/v1/bot/bot_123/leave_call/'],
      ['POST', 'https://us-east-1.recall.ai/api/v1/bot/bot_123/delete_media/'],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ bot_name: 'New name' });
  });
});

describe('helpers', () => {
  it('parses Retry-After', () => {
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 0)).toBe(10);
  });

  it('builds automatic_leave and language options', () => {
    const body = buildCreateBotBody({
      meetingUrl: 'https://zoom.us/j/123456789',
      metadata: {},
      languageCode: 'hi',
      automaticLeave: { waitingRoomTimeoutSec: 600 },
    });
    expect(body.automatic_leave).toEqual({ waiting_room_timeout: 600 });
    expect(body).not.toHaveProperty('join_at');
    expect(JSON.stringify(body.recording_config)).toContain('"language_code":"hi"');
  });
});
