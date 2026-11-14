import type { ChunkSegment } from './chunking';
import type { ClassSummaryOutput, DetectedTopics } from './ai-schemas';

/**
 * Pure helpers: syllabus matching (word overlap, as in the prototype) and the transcript-based drafts used as the
 * fake AI provider's answers in development, so the demo reads like a real class instead of schema samples.
 */

const STOP = new Set(['and', 'the', 'its', 'with', 'for', 'when', 'use', 'uses', 'what', 'how', 'into', 'from', 'that', 'this']);

export function words(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** Best syllabus topic for a free-text title (at least a third of the syllabus topic's words overlap), else null. */
export function matchSyllabusTopic(title: string, candidates: readonly { id: string; name: string }[]): string | null {
  const w = words(title);
  let best: string | null = null;
  let score = 0;
  for (const t of candidates) {
    const tw = words(t.name);
    const s = tw.filter((x) => w.some((y) => y.startsWith(x.slice(0, 5)) || x.startsWith(y.slice(0, 5)))).length / Math.max(1, tw.length);
    if (s > score) {
      score = s;
      best = t.id;
    }
  }
  return score >= 0.33 ? best : null;
}

function firstSentence(text: string): string {
  const m = /^(.+?[.!?])(\s|$)/.exec(text.trim());
  return (m?.[1] ?? text).trim();
}

function clip(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text;
}

/** Splits the recording into topics: planned topic names in order, else three equal parts named from the talk. */
export function draftTopics(
  segments: readonly ChunkSegment[],
  durationSec: number,
  plannedNames: readonly string[],
): DetectedTopics {
  const duration = Math.max(durationSec, segments.reduce((m, s) => Math.max(m, s.endSec), 0), 60);
  const names = plannedNames.length
    ? [...plannedNames]
    : segments.length
      ? ['Introduction', 'Main idea', 'Practice and questions']
      : ['Class'];
  const n = names.length;
  return {
    topics: names.map((title, i) => ({
      title,
      startSec: Math.round((duration * i) / n),
      endSec: Math.round((duration * (i + 1)) / n),
    })),
  };
}

/** A transcript-grounded summary draft (fake provider answer). */
export function draftSummary(
  segments: readonly ChunkSegment[],
  topics: readonly { title: string; startSec: number; endSec: number }[],
  hostName: string | null,
): ClassSummaryOutput {
  const isHost = (s: ChunkSegment) => (hostName ? s.speaker === hostName : true);
  const out = topics.map((t) => {
    const lines = segments.filter((s) => s.startSec >= t.startSec && s.startSec < t.endSec);
    const teach = lines.filter(isHost);
    const asks = lines.filter((s) => !isHost(s) && s.text.includes('?'));
    const points = teach.slice(0, 3).map((l) => clip(firstSentence(l.text), 160));
    const summary = teach.length
      ? `${t.title}: ${teach.slice(0, 2).map((l) => firstSentence(l.text)).join(' ')}${asks.length ? ` Students asked ${asks.length} question${asks.length === 1 ? '' : 's'} here.` : ''}`
      : `${t.title}: covered with explanation and examples from the class.`;
    return {
      title: t.title,
      startSec: t.startSec,
      endSec: t.endSec,
      summary: clip(summary, 1900),
      points: points.length ? points : ['Key ideas from this part of the class.'],
      examples: [],
      signal: asks.length > 1 ? ('mixed' as const) : ('good' as const),
      teacherNote: asks.length ? `${asks.length} student question${asks.length === 1 ? '' : 's'} in this part.` : 'No questions raised.',
      concepts: [],
    };
  });
  const questions = segments.filter((s) => !isHost(s) && s.text.includes('?'));
  const follow = segments.filter((s) => /practice|homework|next class|tonight|revise/i.test(s.text));
  return {
    tldr: clip(
      `This class covered ${topics.map((t) => t.title).join(', ').replace(/, ([^,]*)$/, ' and $1')}.${questions.length ? ` Students asked ${questions.length} question${questions.length === 1 ? '' : 's'}.` : ''}`,
      780,
    ),
    topics: out.length ? out : [{ title: 'Class', startSec: 0, endSec: 60, summary: 'Class summary.', points: [], examples: [], signal: 'good', teacherNote: '', concepts: [] }],
    keyMoments: questions.slice(0, 5).map((q) => ({ atSec: q.startSec, title: `${q.speaker} asked`, text: clip(q.text, 480) })),
    followUps: follow.slice(0, 3).map((f) => clip(firstSentence(f.text), 280)),
    actionItems: {
      teacher: questions.length ? ['Answer the open questions from this class at the start of the next one.'] : [],
      students: follow.slice(0, 2).map((f) => clip(firstSentence(f.text), 280)),
    },
  };
}
