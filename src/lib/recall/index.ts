import 'server-only';
import { getEnv } from '@/lib/env';
import { RecallClient } from './client';
import { getFakeRecall } from './fake';
import type { RecallProvider } from './types';

/**
 * Recall.ai — the only way the app talks to the meeting bot service.
 *
 *   const recall = getRecall();
 *   const bot = await recall.createBot({ meetingUrl, joinAt, metadata: { classId, orgId, recordingId } });
 *
 * RECALL_PROVIDER=fake (default in dev/test without a key) uses an in-memory simulation (./fake.ts).
 */
let cached: { key: string; provider: RecallProvider } | null = null;

export function getRecall(): RecallProvider {
  const env = getEnv();
  if (env.recall.provider === 'fake') return getFakeRecall();
  const key = `${env.recall.baseUrl}|${env.recall.apiKey ?? ''}`;
  if (!cached || cached.key !== key) {
    cached = {
      key,
      provider: new RecallClient({
        apiKey: env.recall.apiKey ?? '',
        baseUrl: env.recall.baseUrl,
        defaultBotName: env.recall.botName,
      }),
    };
  }
  return cached.provider;
}

export {
  RecallClient,
  RecallHttpError,
  buildCreateBotBody,
  isRecallNotFound,
  parseRetryAfter,
} from './client';
export type { RecallClientOptions } from './client';
export {
  FakeRecallProvider,
  FAKE_TIMELINE_SEC,
  advanceFakeBot,
  fakeWebhookEvent,
  getFakeRecall,
  resetFakeRecall,
  type FakeWebhookEventInput,
} from './fake';
export { detectMeetingPlatform, isSupportedMeetingUrl, type DetectedMeetingPlatform } from './meeting-url';
export {
  BOT_STATUS_EVENTS,
  PARTICIPANT_EVENT_ACTIONS,
  RECALL_ARTIFACTS,
  artifactStatusCode,
  parseRecallWebhook,
  type RecallArtifact,
  type RecallArtifactStatus,
  type RecallBot,
  type RecallBotStatusChange,
  type RecallBotStatusEvent,
  type RecallMediaShortcuts,
  type RecallParticipant,
  type RecallParticipantEvent,
  type RecallParticipantEventAction,
  type RecallRecording,
  type RecallSpeakerTimelineEntry,
  type RecallTranscriptEntry,
  type RecallTranscriptResource,
  type RecallWebhookEvent,
} from './schemas';
export { transcriptToSegments, type TranscriptSegment } from './transcript';
export type { CreateBotInput, CreateBotOptions, RecallProvider, UpdateBotInput } from './types';
export {
  signRecallPayload,
  signRecallWebhook,
  verifyRecallWebhook,
  type VerifiedRecallWebhook,
  type VerifyRecallWebhookInput,
} from './webhook';
export { attachWebhookJob, ingestRecallWebhook, type IngestedRecallWebhook } from './intake';
