/** Transcript chunking for long classes (pure, unit tested). */

export interface ChunkSegment {
  startSec: number;
  endSec: number;
  speaker: string;
  text: string;
}

export interface TranscriptChunk {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** One line per segment: "[12:34 | 754s] Priya: text". The seconds let the model cite exact timestamps. */
export function formatLine(s: ChunkSegment): string {
  return `[${clock(s.startSec)} | ${Math.round(s.startSec)}s] ${s.speaker}: ${s.text}`;
}

/**
 * Splits a transcript into chunks of at most `maxChars` characters (never splitting a line), repeating the last
 * `overlapLines` lines of a chunk at the start of the next so a topic crossing a boundary keeps its context.
 */
export function chunkTranscript(
  segments: readonly ChunkSegment[],
  { maxChars = 48_000, overlapLines = 3 }: { maxChars?: number; overlapLines?: number } = {},
): TranscriptChunk[] {
  const lines = segments.map((s) => ({ s, line: formatLine(s) }));
  const chunks: TranscriptChunk[] = [];
  let i = 0;
  while (i < lines.length) {
    const start = i;
    let size = 0;
    while (i < lines.length) {
      const len = (lines[i]?.line.length ?? 0) + 1;
      if (size + len > maxChars && i > start) break;
      size += len;
      i++;
    }
    const part = lines.slice(start, i);
    const first = part[0];
    const last = part[part.length - 1];
    if (!first || !last) break;
    chunks.push({
      index: chunks.length,
      startSec: first.s.startSec,
      endSec: last.s.endSec,
      text: part.map((p) => p.line).join('\n'),
    });
    if (i < lines.length) i = Math.max(start + 1, i - overlapLines);
  }
  return chunks;
}

export function transcriptLength(segments: readonly ChunkSegment[]): number {
  return segments.reduce((n, s) => n + formatLine(s).length + 1, 0);
}
