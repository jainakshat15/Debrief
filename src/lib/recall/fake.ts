import 'server-only';
import { external } from '@/lib/errors';
import { RecallHttpError } from './client';
import type {
  RecallBot,
  RecallBotStatusChange,
  RecallParticipant,
  RecallParticipantEvent,
  RecallRecording,
  RecallSpeakerTimelineEntry,
  RecallTranscriptEntry,
  RecallTranscriptResource,
} from './schemas';
import type { CreateBotInput, RecallProvider, UpdateBotInput } from './types';

/**
 * In-memory Recall stand-in for development and tests. No network.
 *
 * Lifecycle (seconds after `join_at`, or after creation when no join time):
 *   0 joining_call → 5 in_call_recording → 25 call_ended → 32 done
 * `advanceFakeBot(botId, code)` freezes the clock-driven timeline and jumps to `code` (e.g. 'done', 'fatal').
 * Media URLs use the `fake://` scheme and resolve to fixture data through the fake download helpers.
 */
export const FAKE_TIMELINE_SEC = { joining_call: 0, in_call_recording: 5, call_ended: 25, done: 32 } as const;
const SEQUENCE = ['joining_call', 'in_call_recording', 'call_ended', 'done'] as const;

interface FakeBotState {
  id: string;
  n: number;
  meetingUrl: string;
  botName: string;
  joinAt: Date | null;
  createdAt: Date;
  metadata: Record<string, string>;
  /** Explicit timeline after advanceFakeBot(); null = clock-driven. */
  manual: RecallBotStatusChange[] | null;
  mediaDeleted: boolean;
}

const pad = (n: number) => String(n).padStart(4, '0');

export class FakeRecallProvider implements RecallProvider {
  readonly name = 'fake' as const;
  private readonly bots = new Map<string, FakeBotState>();
  private counter = 0;
  private readonly now: () => Date;

  constructor(options: { now?: () => Date } = {}) {
    this.now = options.now ?? (() => new Date());
  }

  private state(botId: string): FakeBotState {
    const s = this.bots.get(botId);
    if (!s) {
      throw external('recall', new RecallHttpError(404, 'GET', `/api/v1/bot/${botId}/`, 'not_found'), {
        retryable: false,
        message: 'The recording bot was not found.',
      });
    }
    return s;
  }

  private statusChanges(s: FakeBotState): RecallBotStatusChange[] {
    if (s.manual) return s.manual;
    const start = (s.joinAt ?? s.createdAt).getTime();
    const elapsedSec = (this.now().getTime() - start) / 1000;
    return SEQUENCE.filter((code) => elapsedSec >= FAKE_TIMELINE_SEC[code]).map((code) => ({
      code,
      message: null,
      sub_code: null,
      created_at: new Date(start + FAKE_TIMELINE_SEC[code] * 1000).toISOString(),
    }));
  }

  private dispatched(s: FakeBotState): boolean {
    return this.statusChanges(s).length > 0;
  }

  private recordingFor(s: FakeBotState, changes: RecallBotStatusChange[]): RecallRecording[] {
    const codes = changes.map((c) => c.code);
    if (!codes.includes('in_call_recording')) return [];
    const done = codes.includes('done');
    const started = changes.find((c) => c.code === 'in_call_recording')?.created_at ?? null;
    const ended = changes.find((c) => c.code === 'call_ended')?.created_at ?? null;
    const media = done && !s.mediaDeleted;
    const status = {
      code: done ? 'done' : 'processing',
      sub_code: null,
      updated_at: this.now().toISOString(),
    };
    return [
      {
        id: `fake_rec_${pad(s.n)}`,
        started_at: started,
        completed_at: ended,
        status,
        metadata: {},
        media_shortcuts: {
          video_mixed: {
            id: `fake_vid_${pad(s.n)}`,
            status,
            format: 'mp4',
            data: { download_url: media ? `fake://video/${s.id}.mp4` : null },
          },
          transcript: {
            id: `fake_tr_${pad(s.n)}`,
            status,
            data: {
              download_url: media ? `fake://transcript/${s.id}` : null,
              provider_data_download_url: null,
            },
          },
          participant_events: {
            id: `fake_pe_${pad(s.n)}`,
            status,
            data: {
              participants_download_url: media ? `fake://participants/${s.id}` : null,
              participant_events_download_url: media ? `fake://participant_events/${s.id}` : null,
              speaker_timeline_download_url: media ? `fake://speaker_timeline/${s.id}` : null,
            },
          },
          meeting_metadata: { id: `fake_mm_${pad(s.n)}`, status, data: { title: 'Class' } },
        },
      },
    ];
  }

  private toBot(s: FakeBotState): RecallBot {
    const changes = this.statusChanges(s);
    return {
      id: s.id,
      meeting_url: s.meetingUrl,
      bot_name: s.botName,
      join_at: s.joinAt?.toISOString() ?? null,
      metadata: s.metadata,
      status_changes: changes,
      recordings: this.recordingFor(s, changes),
    };
  }

  async createBot(input: CreateBotInput): Promise<RecallBot> {
    this.counter += 1;
    const id = `fake_bot_${pad(this.counter)}`;
    const state: FakeBotState = {
      id,
      n: this.counter,
      meetingUrl: input.meetingUrl,
      botName: input.botName ?? 'Debrief Notetaker',
      joinAt: input.joinAt ?? null,
      createdAt: this.now(),
      metadata: { ...input.metadata },
      manual: null,
      mediaDeleted: false,
    };
    this.bots.set(id, state);
    return this.toBot(state);
  }

  async getBot(botId: string): Promise<RecallBot> {
    return this.toBot(this.state(botId));
  }

  async updateBot(botId: string, input: UpdateBotInput): Promise<RecallBot> {
    const s = this.state(botId);
    if (this.dispatched(s)) {
      throw external(
        'recall',
        new RecallHttpError(400, 'PATCH', `/api/v1/bot/${botId}/`, 'update_bot_failed'),
        {
          retryable: false,
          message: 'The bot has already started joining and can no longer be changed.',
        },
      );
    }
    if (input.meetingUrl !== undefined) s.meetingUrl = input.meetingUrl;
    if (input.botName !== undefined) s.botName = input.botName;
    if (input.joinAt !== undefined) s.joinAt = input.joinAt;
    if (input.metadata !== undefined) s.metadata = { ...input.metadata };
    return this.toBot(s);
  }

  async deleteBot(botId: string): Promise<void> {
    const s = this.bots.get(botId);
    if (!s) return;
    if (this.dispatched(s)) {
      throw external(
        'recall',
        new RecallHttpError(400, 'DELETE', `/api/v1/bot/${botId}/`, 'delete_bot_failed'),
        {
          retryable: false,
          message: 'The bot has already joined; ask it to leave the call instead.',
        },
      );
    }
    this.bots.delete(botId);
  }

  async leaveCall(botId: string): Promise<void> {
    const s = this.state(botId);
    const codes = this.statusChanges(s).map((c) => c.code);
    if (codes.includes('in_call_recording') && !codes.includes('call_ended'))
      this.advance(botId, 'call_ended');
  }

  async deleteMedia(botId: string): Promise<void> {
    const s = this.bots.get(botId);
    if (s) s.mediaDeleted = true;
  }

  private findByArtifact(prefix: string, id: string): FakeBotState {
    for (const s of this.bots.values()) if (`${prefix}${pad(s.n)}` === id) return s;
    throw external('recall', new RecallHttpError(404, 'GET', id, 'not_found'), {
      retryable: false,
      message: 'The recording was not found.',
    });
  }

  async getRecording(recordingId: string): Promise<RecallRecording> {
    const s = this.findByArtifact('fake_rec_', recordingId);
    const rec = this.recordingFor(s, this.statusChanges(s))[0];
    if (!rec) throw external('recall', new Error('Recording not started'), { retryable: true });
    return rec;
  }

  async getTranscript(transcriptId: string): Promise<RecallTranscriptResource> {
    const s = this.findByArtifact('fake_tr_', transcriptId);
    const rec = this.recordingFor(s, this.statusChanges(s))[0];
    const shortcut = rec?.media_shortcuts?.transcript;
    return {
      id: transcriptId,
      recording: rec ? { id: rec.id } : null,
      status: shortcut?.status ?? {
        code: 'processing',
        sub_code: null,
        updated_at: this.now().toISOString(),
      },
      data: shortcut?.data ?? null,
      metadata: {},
    };
  }

  /** Jumps a bot to `code` (adds the missing steps of the normal sequence, or appends e.g. 'fatal'). */
  advance(botId: string, code: string, subCode: string | null = null): RecallBot {
    const s = this.state(botId);
    const changes = [...this.statusChanges(s)];
    const at = () => this.now().toISOString();
    const seqIndex = (SEQUENCE as readonly string[]).indexOf(code);
    if (seqIndex >= 0) {
      for (const step of SEQUENCE.slice(0, seqIndex + 1)) {
        if (!changes.some((c) => c.code === step)) {
          changes.push({ code: step, message: null, sub_code: null, created_at: at() });
        }
      }
    } else {
      changes.push({ code, message: null, sub_code: subCode, created_at: at() });
    }
    s.manual = changes;
    return this.toBot(s);
  }

  private botFromUrl(url: string, kind: string): FakeBotState {
    const prefix = `fake://${kind}/`;
    if (!url.startsWith(prefix)) {
      throw external('recall', new Error(`Unexpected fake download URL for ${kind}`), {
        retryable: false,
        message: 'Invalid media download link.',
      });
    }
    const botId = url.slice(prefix.length);
    const s = this.state(botId);
    if (s.mediaDeleted) {
      throw external('recall', new RecallHttpError(404, 'GET', url, 'media_deleted'), {
        retryable: false,
        message: 'The recording media has been deleted.',
      });
    }
    return s;
  }

  async downloadTranscript(url: string): Promise<RecallTranscriptEntry[]> {
    const s = this.botFromUrl(url, 'transcript');
    return fixtureTranscript(hostName(s));
  }

  async downloadParticipants(url: string): Promise<RecallParticipant[]> {
    const s = this.botFromUrl(url, 'participants');
    return fixtureParticipants(hostName(s));
  }

  async downloadParticipantEvents(url: string): Promise<RecallParticipantEvent[]> {
    const s = this.botFromUrl(url, 'participant_events');
    return fixtureParticipantEvents(hostName(s), s.joinAt ?? s.createdAt);
  }

  async downloadSpeakerTimeline(url: string): Promise<RecallSpeakerTimelineEntry[]> {
    const s = this.botFromUrl(url, 'speaker_timeline');
    return fixtureTranscript(hostName(s)).map((entry) => {
      const first = entry.words[0];
      const last = entry.words[entry.words.length - 1];
      return {
        participant: entry.participant,
        start_timestamp: first?.start_timestamp ?? { relative: 0, absolute: null },
        end_timestamp: last?.end_timestamp ?? null,
      };
    });
  }
}

function hostName(s: FakeBotState): string {
  return s.metadata.teacherName ?? 'Teacher';
}

// ---------------------------------------------------------------- fixtures

const FIXTURE_LINES: { speaker: 0 | 1 | 2; start: number; text: string }[] = [
  {
    speaker: 0,
    start: 2,
    text: 'Good evening everyone. Today we cover graph traversals: breadth-first search and depth-first search.',
  },
  {
    speaker: 0,
    start: 14,
    text: 'BFS explores a graph level by level using a queue, and we mark nodes in a visited set so we never process a node twice.',
  },
  {
    speaker: 1,
    start: 31,
    text: 'Why do we mark a node as visited when we add it to the queue and not when we pop it?',
  },
  {
    speaker: 0,
    start: 39,
    text: 'Great question. Marking on enqueue stops the same node from being added many times, which keeps BFS linear in V plus E.',
  },
  {
    speaker: 0,
    start: 56,
    text: 'DFS goes as deep as possible first. You can write it recursively or with an explicit stack.',
  },
  {
    speaker: 2,
    start: 70,
    text: 'Is DFS what we use for topological sort and for finding connected components?',
  },
  {
    speaker: 0,
    start: 78,
    text: 'Yes. DFS finishing times give a topological order on a DAG, and each DFS from an unvisited node finds one component.',
  },
  {
    speaker: 0,
    start: 95,
    text: 'On an unweighted graph BFS also gives shortest paths in number of edges. For weighted edges we will need Dijkstra next class.',
  },
  { speaker: 1, start: 112, text: 'So BFS fails when edges have different weights?' },
  {
    speaker: 0,
    start: 118,
    text: 'Exactly. For practice tonight, implement BFS and DFS on the city map problem and compare the visiting order.',
  },
];

const STUDENT_NAMES = ['Aarav Patel', 'Sneha Iyer'] as const;

function participantAt(index: 0 | 1 | 2, host: string): RecallParticipant {
  return {
    id: 100 + index,
    name: index === 0 ? host : STUDENT_NAMES[index - 1],
    is_host: index === 0,
    platform: 'desktop',
    extra_data: null,
    email: null,
  };
}

export function fixtureParticipants(host: string): RecallParticipant[] {
  return [participantAt(0, host), participantAt(1, host), participantAt(2, host)];
}

export function fixtureTranscript(host: string): RecallTranscriptEntry[] {
  return FIXTURE_LINES.map((line, i) => {
    const next = FIXTURE_LINES[i + 1];
    const end = next ? next.start - 1 : line.start + 10;
    const tokens = line.text.split(/\s+/);
    const step = (end - line.start) / tokens.length;
    return {
      participant: participantAt(line.speaker, host),
      language_code: 'en',
      words: tokens.map((text, w) => ({
        text,
        start_timestamp: { relative: round(line.start + w * step), absolute: null },
        end_timestamp: { relative: round(line.start + (w + 1) * step), absolute: null },
      })),
    };
  });
}

export function fixtureParticipantEvents(host: string, joinedAt: Date): RecallParticipantEvent[] {
  const abs = (sec: number) => new Date(joinedAt.getTime() + sec * 1000).toISOString();
  const ev = (id: string, action: string, who: 0 | 1 | 2, sec: number): RecallParticipantEvent => ({
    id,
    action,
    participant: participantAt(who, host),
    timestamp: { relative: sec, absolute: abs(sec) },
    data: null,
  });
  return [
    ev('pe_1', 'join', 0, 0),
    ev('pe_2', 'join', 1, 20),
    ev('pe_3', 'join', 2, 400),
    ev('pe_4', 'leave', 2, 1300),
    ev('pe_5', 'leave', 1, 1490),
    ev('pe_6', 'leave', 0, 1500),
  ];
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- singleton + helpers

const globalForFake = globalThis as unknown as { __debriefFakeRecall?: FakeRecallProvider };

/** The process-wide fake provider (used by getRecall() when RECALL_PROVIDER=fake). */
export function getFakeRecall(): FakeRecallProvider {
  globalForFake.__debriefFakeRecall ??= new FakeRecallProvider();
  return globalForFake.__debriefFakeRecall;
}

/** Test/dev helper: jump a fake bot to a status code ('in_call_recording', 'done', 'fatal', …). */
export function advanceFakeBot(botId: string, code: string, subCode: string | null = null): RecallBot {
  return getFakeRecall().advance(botId, code, subCode);
}

/** Test helper: a fresh process-wide fake (drops all bots). */
export function resetFakeRecall(options: { now?: () => Date } = {}): FakeRecallProvider {
  globalForFake.__debriefFakeRecall = new FakeRecallProvider(options);
  return globalForFake.__debriefFakeRecall;
}

export interface FakeWebhookEventInput {
  /** e.g. 'bot.done', 'transcript.done', 'recording.failed'. */
  event: string;
  botId: string;
  /** Status code; defaults to the event suffix. */
  code?: string;
  subCode?: string | null;
  metadata?: Record<string, unknown>;
  recordingId?: string;
  /** Id of the artifact named by the event prefix (transcript id, participant_events id, …). */
  artifactId?: string;
  updatedAt?: Date;
}

/** Builds a webhook body shaped like Recall's (see docs.recall.ai bot status / recording webhooks). */
export function fakeWebhookEvent(input: FakeWebhookEventInput): Record<string, unknown> {
  const dot = input.event.indexOf('.');
  const prefix = input.event.slice(0, dot);
  const suffix = input.event.slice(dot + 1);
  const status = {
    code: input.code ?? suffix,
    sub_code: input.subCode ?? null,
    updated_at: (input.updatedAt ?? new Date()).toISOString(),
  };
  const bot = { id: input.botId, metadata: input.metadata ?? {} };
  if (prefix === 'bot') return { event: input.event, data: { data: status, bot } };
  const data: Record<string, unknown> = {
    data: status,
    bot,
    recording: { id: input.recordingId ?? `fake_rec_unknown`, metadata: {} },
  };
  if (prefix !== 'recording')
    data[prefix] = { id: input.artifactId ?? `fake_${prefix}_unknown`, metadata: {} };
  return { event: input.event, data };
}
