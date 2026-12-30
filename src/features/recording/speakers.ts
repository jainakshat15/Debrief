/** Gives transcript words to the person who was speaking (pure; unit-tested). */

export interface TimedWords {
  startSec: number;
  endSec: number;
  /** [second the word starts at, word] */
  words: [number, string][];
}
export interface Turn {
  participantId: string | null;
  startSec: number;
  endSec: number;
}
export interface SpokenLine {
  participantId: string | null;
  startSec: number;
  endSec: number;
  text: string;
}

/** Meeting apps mark a speaker a moment late and drop the mark early. */
const NEAR = 1.5;
/** A stretch this short between two of someone else's is a wobble of the speaker mark, not a new speaker. */
const BLIP_WORDS = 2;

/** `turns` sorted by start. The turn that began last wins when people talk over each other. */
function speakerAt(turns: readonly Turn[], t: number): string | null | undefined {
  let lo = 0;
  let hi = turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((turns[mid] as Turn).startSec <= t) lo = mid + 1;
    else hi = mid;
  }
  let near: { who: string | null; away: number } | undefined;
  const consider = (turn: Turn) => {
    const away = t < turn.startSec ? turn.startSec - t : Math.max(0, t - turn.endSec);
    if (away <= NEAR && (!near || away < near.away)) near = { who: turn.participantId, away };
  };
  // Long turns can start far back; 50 is plenty for overlapping ones.
  for (let i = lo - 1; i >= 0 && i >= lo - 50; i--) {
    consider(turns[i] as Turn);
    if (near?.away === 0) return near.who;
  }
  const next = turns[lo];
  if (next) consider(next);
  return near?.who;
}

export function linesBySpeaker(segments: readonly TimedWords[], unsorted: readonly Turn[]): SpokenLine[] {
  const turns = [...unsorted].sort((a, b) => a.startSec - b.startSec);
  const lines: SpokenLine[] = [];
  let previous: string | null = null;
  for (const s of segments) {
    const runs: { who: string | null; words: [number, string][] }[] = [];
    for (const word of s.words) {
      const who: string | null = speakerAt(turns, word[0]) ?? runs.at(-1)?.who ?? previous;
      const run = runs.at(-1);
      if (run && run.who === who) run.words.push(word);
      else runs.push({ who, words: [word] });
    }
    for (let i = 1; i < runs.length - 1; i++) {
      const [before, run, after] = [runs[i - 1], runs[i], runs[i + 1]];
      if (!before || !run || !after || run.words.length > BLIP_WORDS || before.who !== after.who) continue;
      before.words.push(...run.words, ...after.words);
      runs.splice(i, 2);
      i--;
    }
    runs.forEach((run, i) => {
      const text = run.words
        .map((w) => w[1])
        .join(' ')
        .trim();
      const first = run.words[0];
      if (!text || !first) return;
      const startSec = first[0];
      lines.push({
        participantId: run.who,
        startSec,
        endSec: Math.max(startSec, runs[i + 1]?.words[0]?.[0] ?? s.endSec),
        text,
      });
      previous = run.who;
    });
  }
  return lines;
}
