import 'server-only';
import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';
import type { TranscriptSegment } from '@/lib/recall';

/**
 * Transcription of uploaded recordings.
 *
 * Recall.ai only transcribes media its own bots (or desktop SDK) recorded — its async transcription endpoint
 * (`POST /api/v1/recording/{id}/create_transcript/`) takes a Recall recording id, not an arbitrary file. Uploads
 * therefore go through this interface. Implementations:
 * - `fake` (dev/test, when AI or Recall run on fake providers): a deterministic transcript;
 * - `unconfigured` (production until the platform exposes speech-to-text in `@/lib/ai`): fails clearly.
 * See docs/features/recording.md ("Uploads") and the platform request for `ai.transcribe()`.
 */
export interface TranscriptionInput {
  storageKey: string;
  mimeType: string;
  filename: string;
  sizeBytes: number;
}

export interface TranscriptionResult {
  segments: TranscriptSegment[];
  durationSec: number;
  language: string | null;
}

export interface Transcriber {
  readonly name: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}

const UPLOAD_LINES: { speaker: 0 | 1 | 2; start: number; text: string }[] = [
  { speaker: 0, start: 3, text: "Let's begin. Today is about writing a clear claim and backing it with strong evidence." },
  { speaker: 0, start: 21, text: 'A claim is one sentence that takes a position someone could disagree with.' },
  { speaker: 1, start: 40, text: 'Can a claim be a question, like should schools ban phones?' },
  { speaker: 0, start: 48, text: 'Good question. A question is a topic, not a claim. Turn it into a position: schools should ban phones in class.' },
  { speaker: 0, start: 75, text: 'Evidence has to be specific: a number, a study, an example, or a quote from an expert.' },
  { speaker: 2, start: 98, text: 'Is a personal story strong evidence?' },
  { speaker: 0, start: 104, text: 'It can support a point, but pair it with data so the reader trusts it is not a one-off.' },
  { speaker: 0, start: 126, text: 'For homework, write one claim and two pieces of evidence on the school uniform debate.' },
];

const SPEAKERS = ['Teacher', 'Speaker 2', 'Speaker 3'] as const;

export class FakeTranscriber implements Transcriber {
  readonly name = 'fake';
  async transcribe(): Promise<TranscriptionResult> {
    const segments = UPLOAD_LINES.map((line, seq) => {
      const next = UPLOAD_LINES[seq + 1];
      return {
        seq,
        speakerExternalId: `speaker_${line.speaker}`,
        speakerName: SPEAKERS[line.speaker],
        startSec: line.start,
        endSec: next ? next.start - 1 : line.start + 12,
        text: line.text,
      };
    });
    return { segments, durationSec: 150, language: 'en' };
  }
}

export class UnconfiguredTranscriber implements Transcriber {
  readonly name = 'unconfigured';
  async transcribe(): Promise<TranscriptionResult> {
    throw new AppError('EXTERNAL_SERVICE', {
      retryable: false,
      provider: 'transcription',
      message: "Transcribing uploaded recordings isn't set up on this server yet. Send the bot to the meeting instead.",
    });
  }
}

let override: Transcriber | null = null;

/** Test hook. */
export function setTranscriberForTests(t: Transcriber | null) {
  override = t;
}

export function getTranscriber(): Transcriber {
  if (override) return override;
  const env = getEnv();
  if (env.ai.provider === 'fake' || env.recall.provider === 'fake') return new FakeTranscriber();
  return new UnconfiguredTranscriber();
}
