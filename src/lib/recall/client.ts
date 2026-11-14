import 'server-only';
import type { z } from 'zod';
import { type AppError, external, isAppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  botSchema,
  participantEventsDownloadSchema,
  participantsDownloadSchema,
  recordingSchema,
  speakerTimelineDownloadSchema,
  transcriptDownloadSchema,
  transcriptResourceSchema,
  type RecallBot,
} from './schemas';
import type { CreateBotInput, CreateBotOptions, RecallProvider, UpdateBotInput } from './types';

/** HTTP failure from Recall, kept as the `cause` of the EXTERNAL_SERVICE AppError. */
export class RecallHttpError extends Error {
  override readonly name = 'RecallHttpError';
  constructor(
    readonly status: number,
    readonly method: string,
    readonly path: string,
    /** Recall's error code/detail, truncated. Never contains our API key. */
    readonly detail: string | null,
  ) {
    super(`Recall ${method} ${path} failed with ${status}${detail ? `: ${detail}` : ''}`);
  }
}

/** True when an error (or its cause) is a Recall 404. */
export function isRecallNotFound(error: unknown): boolean {
  const cause = isAppError(error) ? error.cause : error;
  return cause instanceof RecallHttpError && cause.status === 404;
}

export interface RecallClientOptions {
  apiKey: string;
  /** e.g. https://us-east-1.recall.ai */
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Retries for idempotent requests (GET/DELETE and downloads). */
  maxRetries?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Bot display name when the caller doesn't pass one. */
  defaultBotName?: string;
}

interface RequestOptions<T> {
  body?: unknown;
  schema?: z.ZodType<T>;
  retry: boolean;
  /** Map 404 to success (idempotent deletes). */
  allowNotFound?: boolean;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 507]);
const MAX_BACKOFF_MS = 10_000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Seconds from a Retry-After header (delta seconds or HTTP date). */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

async function readDetail(res: Response): Promise<string | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    try {
      const json: unknown = JSON.parse(text);
      if (json && typeof json === 'object') {
        const o = json as Record<string, unknown>;
        const parts = [o.code, o.detail, o.message].filter((v): v is string => typeof v === 'string');
        if (parts.length) return parts.join(': ').slice(0, 300);
      }
    } catch {
      // not JSON
    }
    return text.slice(0, 300);
  } catch {
    return null;
  }
}

function toAppError(
  status: number,
  method: string,
  path: string,
  detail: string | null,
  retryAfter: number | null,
) {
  const cause = new RecallHttpError(status, method, path, detail);
  if (status === 507) {
    return external('recall', cause, {
      retryable: true,
      retryAfterSec: retryAfter ?? 30,
      message: 'No recording bot is available right now. We will try again shortly.',
    });
  }
  if (status === 429) {
    return external('recall', cause, {
      retryable: true,
      retryAfterSec: retryAfter ?? 10,
      message: 'The recording service is busy. Please try again shortly.',
    });
  }
  if (status >= 500 || status === 408) {
    return external('recall', cause, {
      retryable: true,
      ...(retryAfter !== null ? { retryAfterSec: retryAfter } : {}),
    });
  }
  if (status === 401 || status === 403) {
    return external('recall', cause, {
      retryable: false,
      message: 'The recording service rejected our credentials. Please contact support.',
    });
  }
  if (status === 404) {
    return external('recall', cause, { retryable: false, message: 'The recording bot was not found.' });
  }
  return external('recall', cause, {
    retryable: false,
    message: 'The recording service rejected the request. Check the meeting link and try again.',
  });
}

/** Real Recall.ai REST client (https://docs.recall.ai). */
export class RecallClient implements RecallProvider {
  readonly name = 'recall' as const;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly baseUrl: string;

  constructor(private readonly options: RecallClientOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
    this.sleep = options.sleep ?? defaultSleep;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
  }

  private backoffMs(attempt: number, retryAfterSec: number | null): number {
    if (retryAfterSec !== null) return Math.min(retryAfterSec * 1000, 60_000);
    const base = Math.min(500 * 2 ** attempt, MAX_BACKOFF_MS);
    return Math.round(base / 2 + Math.random() * (base / 2));
  }

  /** Runs `doFetch` with timeout, retries (when allowed) and error mapping. */
  private async send(
    method: string,
    label: string,
    doFetch: (signal: AbortSignal) => Promise<Response>,
    retry: boolean,
  ): Promise<Response> {
    const attempts = retry ? this.maxRetries + 1 : 1;
    let lastError: AppError | null = null;
    for (let attempt = 0; attempt < attempts; attempt++) {
      let res: Response;
      try {
        res = await doFetch(AbortSignal.timeout(this.timeoutMs));
      } catch (error) {
        const timedOut =
          error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        lastError = external('recall', error, {
          retryable: true,
          message: timedOut
            ? 'The recording service took too long to respond.'
            : 'Could not reach the recording service.',
        });
        if (attempt + 1 < attempts) {
          await this.sleep(this.backoffMs(attempt, null));
          continue;
        }
        throw lastError;
      }
      if (res.ok) return res;
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'));
      const detail = await readDetail(res);
      lastError = toAppError(res.status, method, label, detail, retryAfter);
      if (res.status === 404) throw lastError;
      if (RETRYABLE_STATUS.has(res.status) && attempt + 1 < attempts) {
        logger.warn(
          { provider: 'recall', method, path: label, status: res.status, attempt },
          'recall: retrying',
        );
        await this.sleep(this.backoffMs(attempt, retryAfter));
        continue;
      }
      throw lastError;
    }
    throw lastError ?? external('recall', new Error('Recall request failed'));
  }

  private async request<T>(method: string, path: string, opts: RequestOptions<T>): Promise<T | undefined> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await this.send(
        method,
        path,
        (signal) =>
          this.fetchImpl(url, {
            method,
            signal,
            headers: {
              Authorization: `Token ${this.options.apiKey}`,
              Accept: 'application/json',
              ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            },
            ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
          }),
        opts.retry,
      );
    } catch (error) {
      if (opts.allowNotFound && isRecallNotFound(error)) return undefined;
      throw error;
    }
    if (!opts.schema) return undefined;
    return this.parse(res, opts.schema, path);
  }

  private async parse<T>(res: Response, schema: z.ZodType<T>, label: string): Promise<T> {
    let json: unknown;
    try {
      json = await res.json();
    } catch (error) {
      throw external('recall', error, {
        retryable: true,
        message: 'The recording service sent an invalid response.',
      });
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      logger.error(
        { provider: 'recall', path: label, issues: parsed.error.issues.slice(0, 5) },
        'recall: unexpected response shape',
      );
      throw external('recall', parsed.error, {
        retryable: false,
        message: 'The recording service sent an unexpected response.',
      });
    }
    return parsed.data;
  }

  private async required<T>(promise: Promise<T | undefined>): Promise<T> {
    const value = await promise;
    if (value === undefined) throw external('recall', new Error('Empty response'), { retryable: true });
    return value;
  }

  createBot(input: CreateBotInput, options: CreateBotOptions = {}): Promise<RecallBot> {
    return this.required(
      this.request('POST', '/api/v1/bot/', {
        body: buildCreateBotBody(input, this.options.defaultBotName),
        schema: botSchema,
        retry: options.retry ?? false,
      }),
    );
  }

  getBot(botId: string): Promise<RecallBot> {
    return this.required(
      this.request('GET', `/api/v1/bot/${encodeURIComponent(botId)}/`, { schema: botSchema, retry: true }),
    );
  }

  updateBot(botId: string, input: UpdateBotInput): Promise<RecallBot> {
    const body: Record<string, unknown> = {};
    if (input.meetingUrl !== undefined) body.meeting_url = input.meetingUrl;
    if (input.botName !== undefined) body.bot_name = input.botName;
    if (input.joinAt !== undefined) body.join_at = input.joinAt.toISOString();
    if (input.metadata !== undefined) body.metadata = input.metadata;
    return this.required(
      this.request('PATCH', `/api/v1/bot/${encodeURIComponent(botId)}/`, {
        body,
        schema: botSchema,
        retry: false,
      }),
    );
  }

  async deleteBot(botId: string): Promise<void> {
    await this.request('DELETE', `/api/v1/bot/${encodeURIComponent(botId)}/`, {
      retry: true,
      allowNotFound: true,
    });
  }

  async leaveCall(botId: string): Promise<void> {
    await this.request('POST', `/api/v1/bot/${encodeURIComponent(botId)}/leave_call/`, { retry: false });
  }

  async deleteMedia(botId: string): Promise<void> {
    await this.request('POST', `/api/v1/bot/${encodeURIComponent(botId)}/delete_media/`, {
      retry: true,
      allowNotFound: true,
    });
  }

  getRecording(recordingId: string) {
    return this.required(
      this.request('GET', `/api/v1/recording/${encodeURIComponent(recordingId)}/`, {
        schema: recordingSchema,
        retry: true,
      }),
    );
  }

  getTranscript(transcriptId: string) {
    return this.required(
      this.request('GET', `/api/v1/transcript/${encodeURIComponent(transcriptId)}/`, {
        schema: transcriptResourceSchema,
        retry: true,
      }),
    );
  }

  /** Fetches a presigned download URL (no Authorization header — the URL carries its own auth). */
  private async download<T>(url: string, schema: z.ZodType<T>, label: string): Promise<T> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch (error) {
      throw external('recall', error, { retryable: false, message: 'Invalid media download link.' });
    }
    if (parsedUrl.protocol !== 'https:') {
      throw external('recall', new Error(`Refusing non-https download (${parsedUrl.protocol})`), {
        retryable: false,
        message: 'Invalid media download link.',
      });
    }
    const res = await this.send(
      'GET',
      label,
      (signal) =>
        this.fetchImpl(parsedUrl, { method: 'GET', signal, headers: { Accept: 'application/json' } }),
      true,
    );
    return this.parse(res, schema, label);
  }

  downloadTranscript(url: string) {
    return this.download(url, transcriptDownloadSchema, 'download:transcript');
  }

  downloadParticipants(url: string) {
    return this.download(url, participantsDownloadSchema, 'download:participants');
  }

  downloadParticipantEvents(url: string) {
    return this.download(url, participantEventsDownloadSchema, 'download:participant_events');
  }

  downloadSpeakerTimeline(url: string) {
    return this.download(url, speakerTimelineDownloadSchema, 'download:speaker_timeline');
  }
}

/** Builds the POST /api/v1/bot/ body from our input (exported for tests). */
export function buildCreateBotBody(
  input: CreateBotInput,
  defaultBotName = 'Debrief Notetaker',
): Record<string, unknown> {
  const recordingConfig: Record<string, unknown> = {
    transcript: {
      provider: {
        recallai_streaming: {
          mode: 'prioritize_accuracy',
          ...(input.languageCode ? { language_code: input.languageCode } : {}),
        },
      },
    },
    video_mixed_mp4: {},
    participant_events: {},
    meeting_metadata: {},
  };
  if (input.retentionHours !== undefined && input.retentionHours !== null) {
    recordingConfig.retention = { type: 'timed', hours: input.retentionHours };
  }
  const body: Record<string, unknown> = {
    meeting_url: input.meetingUrl,
    bot_name: (input.botName ?? defaultBotName).slice(0, 100),
    recording_config: recordingConfig,
    metadata: input.metadata,
  };
  if (input.joinAt) body.join_at = input.joinAt.toISOString();
  if (input.automaticLeave) {
    const leave: Record<string, number> = {};
    if (input.automaticLeave.waitingRoomTimeoutSec !== undefined) {
      leave.waiting_room_timeout = input.automaticLeave.waitingRoomTimeoutSec;
    }
    if (input.automaticLeave.nooneJoinedTimeoutSec !== undefined) {
      leave.noone_joined_timeout = input.automaticLeave.nooneJoinedTimeoutSec;
    }
    if (Object.keys(leave).length) body.automatic_leave = leave;
  }
  return body;
}
