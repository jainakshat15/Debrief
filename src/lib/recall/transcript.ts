import type { RecallTranscriptEntry } from './schemas';

export interface TranscriptSegment {
  seq: number;
  /** Recall participant id as a string (unique within one meeting only). */
  speakerExternalId: string;
  speakerName: string | null;
  startSec: number;
  endSec: number;
  text: string;
}

/**
 * Turns Recall's normalized transcript (one entry per utterance with word timings) into ordered segments.
 * Entries without words are dropped. Text is the words joined with single spaces.
 */
export function transcriptToSegments(entries: readonly RecallTranscriptEntry[]): TranscriptSegment[] {
  const segments: Omit<TranscriptSegment, 'seq'>[] = [];
  for (const entry of entries) {
    const words = entry.words.filter((w) => w.text.trim() !== '');
    const firstWord = words[0];
    const lastWord = words[words.length - 1];
    if (!firstWord || !lastWord) continue;
    const startSec = firstWord.start_timestamp.relative;
    const endSec = lastWord.end_timestamp?.relative ?? lastWord.start_timestamp.relative;
    segments.push({
      speakerExternalId: String(entry.participant.id),
      speakerName: entry.participant.name ?? null,
      startSec: round(startSec),
      endSec: round(Math.max(endSec, startSec)),
      text: words
        .map((w) => w.text.trim())
        .join(' ')
        .replace(/\s+([,.;:!?])/g, '$1'),
    });
  }
  segments.sort((a, b) => a.startSec - b.startSec);
  return segments.map((s, seq) => ({ seq, ...s }));
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
