import { z } from 'zod';
import { AppError } from '@/lib/errors';

/**
 * Zod schemas for Recall.ai API responses, media downloads and webhook payloads.
 * Lenient by design (Recall adds fields and codes over time): undocumented fields are optional, objects are loose,
 * and status codes / sub codes are never treated as closed enums.
 */

const metadataSchema = z.record(z.string(), z.unknown());

/** Artifact status: Recall returns `{ code, sub_code, updated_at }`; tolerate a bare string too. */
export const artifactStatusSchema = z.union([
  z.string(),
  z.looseObject({ code: z.string(), sub_code: z.string().nullish(), updated_at: z.string().nullish() }),
]);

export const botStatusChangeSchema = z.looseObject({
  code: z.string(),
  message: z.string().nullish(),
  created_at: z.string(),
  sub_code: z.string().nullish(),
});
export type RecallBotStatusChange = z.infer<typeof botStatusChangeSchema>;

export const mediaShortcutsSchema = z.looseObject({
  video_mixed: z
    .looseObject({
      id: z.string().nullish(),
      status: artifactStatusSchema.nullish(),
      format: z.string().nullish(),
      data: z.looseObject({ download_url: z.string().nullish() }).nullish(),
    })
    .nullish(),
  transcript: z
    .looseObject({
      id: z.string().nullish(),
      status: artifactStatusSchema.nullish(),
      data: z
        .looseObject({
          download_url: z.string().nullish(),
          provider_data_download_url: z.string().nullish(),
        })
        .nullish(),
    })
    .nullish(),
  participant_events: z
    .looseObject({
      id: z.string().nullish(),
      status: artifactStatusSchema.nullish(),
      data: z
        .looseObject({
          participants_download_url: z.string().nullish(),
          participant_events_download_url: z.string().nullish(),
          speaker_timeline_download_url: z.string().nullish(),
        })
        .nullish(),
    })
    .nullish(),
  meeting_metadata: z
    .looseObject({
      id: z.string().nullish(),
      status: artifactStatusSchema.nullish(),
      data: z.looseObject({}).nullish(),
    })
    .nullish(),
});
export type RecallMediaShortcuts = z.infer<typeof mediaShortcutsSchema>;

export const recordingSchema = z.looseObject({
  id: z.string(),
  created_at: z.string().nullish(),
  started_at: z.string().nullish(),
  completed_at: z.string().nullish(),
  expires_at: z.string().nullish(),
  status: artifactStatusSchema.nullish(),
  media_shortcuts: mediaShortcutsSchema.nullish(),
  metadata: metadataSchema.nullish(),
});
export type RecallRecording = z.infer<typeof recordingSchema>;

export const botSchema = z.looseObject({
  id: z.string(),
  // Recall returns either the URL string or an object ({ meeting_id, platform, … }) depending on the platform.
  meeting_url: z.unknown().nullish(),
  bot_name: z.string().nullish(),
  join_at: z.string().nullish(),
  metadata: metadataSchema.nullish(),
  status_changes: z.array(botStatusChangeSchema).default([]),
  recordings: z.array(recordingSchema).default([]),
});
export type RecallBot = z.infer<typeof botSchema>;

export const transcriptResourceSchema = z.looseObject({
  id: z.string(),
  recording: z.looseObject({ id: z.string() }).nullish(),
  status: artifactStatusSchema.nullish(),
  data: z
    .looseObject({ download_url: z.string().nullish(), provider_data_download_url: z.string().nullish() })
    .nullish(),
  metadata: metadataSchema.nullish(),
});
export type RecallTranscriptResource = z.infer<typeof transcriptResourceSchema>;

// ---------------------------------------------------------------- media downloads

export const participantSchema = z.looseObject({
  id: z.union([z.number(), z.string()]),
  name: z.string().nullish(),
  is_host: z.boolean().nullish(),
  platform: z.string().nullish(),
  extra_data: z.unknown().nullish(),
  email: z.string().nullish(),
});
export type RecallParticipant = z.infer<typeof participantSchema>;

export const timestampSchema = z.looseObject({
  relative: z.number(),
  absolute: z.string().nullish(),
});

export const transcriptWordSchema = z.looseObject({
  text: z.string(),
  start_timestamp: timestampSchema,
  end_timestamp: timestampSchema.nullish(),
});

export const transcriptEntrySchema = z.looseObject({
  participant: participantSchema,
  language_code: z.string().nullish(),
  words: z.array(transcriptWordSchema),
});
export type RecallTranscriptEntry = z.infer<typeof transcriptEntrySchema>;
export const transcriptDownloadSchema = z.array(transcriptEntrySchema);

export const participantsDownloadSchema = z.array(participantSchema);

/** Known actions; unknown strings are accepted too. */
export const PARTICIPANT_EVENT_ACTIONS = [
  'join',
  'leave',
  'update',
  'speech_on',
  'speech_off',
  'webcam_on',
  'webcam_off',
  'screenshare_on',
  'screenshare_off',
  'chat_message',
] as const;
export type RecallParticipantEventAction = (typeof PARTICIPANT_EVENT_ACTIONS)[number] | (string & {});

export const participantEventSchema = z.looseObject({
  id: z.string().nullish(),
  action: z.string(),
  participant: participantSchema,
  timestamp: timestampSchema,
  data: z.looseObject({ text: z.string().nullish(), to: z.string().nullish() }).nullish(),
});
export type RecallParticipantEvent = z.infer<typeof participantEventSchema>;
export const participantEventsDownloadSchema = z.array(participantEventSchema);

export const speakerTimelineEntrySchema = z.looseObject({
  participant: participantSchema,
  start_timestamp: timestampSchema,
  end_timestamp: timestampSchema.nullish(),
});
export type RecallSpeakerTimelineEntry = z.infer<typeof speakerTimelineEntrySchema>;
export const speakerTimelineDownloadSchema = z.array(speakerTimelineEntrySchema);

// ---------------------------------------------------------------- webhooks

export const BOT_STATUS_EVENTS = [
  'bot.joining_call',
  'bot.in_waiting_room',
  'bot.in_call_not_recording',
  'bot.recording_permission_allowed',
  'bot.recording_permission_denied',
  'bot.in_call_recording',
  'bot.call_ended',
  'bot.done',
  'bot.fatal',
  'bot.breakout_room_entered',
  'bot.breakout_room_left',
  'bot.breakout_room_opened',
  'bot.breakout_room_closed',
] as const;
export type RecallBotStatusEvent = (typeof BOT_STATUS_EVENTS)[number] | (string & {});

export const RECALL_ARTIFACTS = [
  'recording',
  'transcript',
  'participant_events',
  'video_mixed',
  'video_separate',
  'audio_mixed',
  'audio_separate',
  'meeting_metadata',
] as const;
export type RecallArtifact = (typeof RECALL_ARTIFACTS)[number];
export type RecallArtifactStatus = 'processing' | 'done' | 'failed' | 'deleted';

const webhookRefSchema = z.looseObject({ id: z.string(), metadata: metadataSchema.nullish() });

export const webhookEnvelopeSchema = z.looseObject({
  event: z.string().min(1),
  data: z.looseObject({
    data: z.looseObject({
      code: z.string(),
      sub_code: z.string().nullish(),
      updated_at: z.string().nullish(),
    }),
    bot: webhookRefSchema.nullish(),
    recording: webhookRefSchema.nullish(),
    transcript: webhookRefSchema.nullish(),
    participant_events: webhookRefSchema.nullish(),
    video_mixed: webhookRefSchema.nullish(),
    video_separate: webhookRefSchema.nullish(),
    audio_mixed: webhookRefSchema.nullish(),
    audio_separate: webhookRefSchema.nullish(),
    meeting_metadata: webhookRefSchema.nullish(),
  }),
});
export type RecallWebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;

export type RecallWebhookEvent =
  | {
      kind: 'bot_status';
      event: RecallBotStatusEvent;
      botId: string;
      code: string;
      subCode: string | null;
      updatedAt: string | null;
      metadata: Record<string, unknown>;
    }
  | {
      kind: 'artifact';
      event: string;
      artifact: RecallArtifact | (string & {});
      status: RecallArtifactStatus | (string & {});
      botId: string | null;
      recordingId: string | null;
      artifactId: string | null;
      code: string;
      subCode: string | null;
      updatedAt: string | null;
      metadata: Record<string, unknown>;
    }
  | { kind: 'unknown'; event: string };

const unknownEventSchema = z.looseObject({ event: z.string().min(1) });

/**
 * Parses a (verified) Recall webhook body into a typed event.
 * Throws VALIDATION when the body is not a Recall webhook at all; returns `kind: 'unknown'` for events we don't handle.
 */
export function parseRecallWebhook(json: unknown): RecallWebhookEvent {
  const parsed = webhookEnvelopeSchema.safeParse(json);
  if (!parsed.success) {
    const bare = unknownEventSchema.safeParse(json);
    if (bare.success) return { kind: 'unknown', event: bare.data.event };
    throw new AppError('VALIDATION', { message: 'Unrecognised webhook payload.', retryable: false });
  }
  const { event, data } = parsed.data;
  const status = data.data;
  const subCode = status.sub_code ?? null;
  const updatedAt = status.updated_at ?? null;

  if (event.startsWith('bot.')) {
    if (!data.bot) return { kind: 'unknown', event };
    return {
      kind: 'bot_status',
      event,
      botId: data.bot.id,
      code: status.code,
      subCode,
      updatedAt,
      metadata: data.bot.metadata ?? {},
    };
  }

  const dot = event.lastIndexOf('.');
  if (dot <= 0) return { kind: 'unknown', event };
  const artifact = event.slice(0, dot);
  const artifactStatus = event.slice(dot + 1);
  const ref = (data as Record<string, unknown>)[artifact];
  const artifactRef = webhookRefSchema.safeParse(ref);
  return {
    kind: 'artifact',
    event,
    artifact,
    status: artifactStatus,
    botId: data.bot?.id ?? null,
    recordingId: data.recording?.id ?? null,
    artifactId: artifactRef.success ? artifactRef.data.id : null,
    code: status.code,
    subCode,
    updatedAt,
    metadata: data.recording?.metadata ?? data.bot?.metadata ?? {},
  };
}

/** The code of an artifact status (object or string form). */
export function artifactStatusCode(
  status: z.infer<typeof artifactStatusSchema> | null | undefined,
): string | null {
  if (status === null || status === undefined) return null;
  return typeof status === 'string' ? status : status.code;
}
