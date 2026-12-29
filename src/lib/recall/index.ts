import 'server-only';
import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { RecallClient } from './client';
import { getFakeRecall } from './fake';
import type { RecallProvider } from './types';

/**
 * Recall.ai — the only way the app talks to the meeting bot service.
 *
 *   const recall = getRecall();
 *   const bot = await recall.createBot({ meetingUrl, joinAt, metadata: { classId, orgId, recordingId } });
 *
 * Without RECALL_API_KEY there is no bot: `recallEnabled()` is false, the UI hides every bot feature and this throws.
 * RECALL_PROVIDER=fake (tests and demos only) uses an in-memory simulation (./fake.ts).
 */
/** What a caller gets for any bot request on a server without a Recall key. */
export function botUnavailable(): AppError {
  return new AppError('FEATURE_DISABLED', {
    message: 'The meeting bot is not available. Use the class recorder extension or upload the recording.',
    retryable: false,
  });
}

/** Whether this server has a meeting bot at all (a Recall API key, or the explicit fake used by tests and demos). */
export function recallEnabled(): boolean {
  return getEnv().recall.provider !== 'none';
}

let cached: { key: string; provider: RecallProvider } | null = null;

export function getRecall(): RecallProvider {
  const env = getEnv();
  if (env.recall.provider === 'fake') return getFakeRecall();
  if (env.recall.provider === 'none') throw botUnavailable();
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
