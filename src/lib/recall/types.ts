import type {
  RecallBot,
  RecallParticipant,
  RecallParticipantEvent,
  RecallRecording,
  RecallSpeakerTimelineEntry,
  RecallTranscriptEntry,
  RecallTranscriptResource,
} from './schemas';

export interface CreateBotInput {
  meetingUrl: string;
  /** Display name in the meeting (defaults to env RECALL_BOT_NAME). */
  botName?: string;
  /**
   * When to join. More than 10 minutes ahead = a scheduled bot (guaranteed on time); otherwise an ad-hoc bot,
   * which can fail with 507 when Recall's pool is empty (mapped to a retryable EXTERNAL_SERVICE error).
   */
  joinAt?: Date | null;
  /** Our ids (classId, orgId, recordingId…). Recall requires string values. */
  metadata: Record<string, string>;
  /** BCP-47 language for Recall.ai transcription (omit for the provider default). */
  languageCode?: string;
  /** Media retention in hours; null/undefined keeps Recall's default. */
  retentionHours?: number | null;
  automaticLeave?: {
    waitingRoomTimeoutSec?: number;
    nooneJoinedTimeoutSec?: number;
  };
}

export interface UpdateBotInput {
  meetingUrl?: string;
  botName?: string;
  joinAt?: Date;
  metadata?: Record<string, string>;
}

export interface CreateBotOptions {
  /** Retry on 429/5xx (including 507). Off by default: create is not idempotent. */
  retry?: boolean;
}

/** Everything the app may do with Recall. Real client in ./client.ts, in-memory fake in ./fake.ts. */
export interface RecallProvider {
  readonly name: 'recall' | 'fake';
  createBot(input: CreateBotInput, options?: CreateBotOptions): Promise<RecallBot>;
  getBot(botId: string): Promise<RecallBot>;
  updateBot(botId: string, input: UpdateBotInput): Promise<RecallBot>;
  /** Deletes a scheduled bot. Idempotent: a bot that no longer exists counts as deleted. */
  deleteBot(botId: string): Promise<void>;
  leaveCall(botId: string): Promise<void>;
  deleteMedia(botId: string): Promise<void>;
  getRecording(recordingId: string): Promise<RecallRecording>;
  getTranscript(transcriptId: string): Promise<RecallTranscriptResource>;
  downloadTranscript(url: string): Promise<RecallTranscriptEntry[]>;
  downloadParticipants(url: string): Promise<RecallParticipant[]>;
  downloadParticipantEvents(url: string): Promise<RecallParticipantEvent[]>;
  downloadSpeakerTimeline(url: string): Promise<RecallSpeakerTimelineEntry[]>;
}
