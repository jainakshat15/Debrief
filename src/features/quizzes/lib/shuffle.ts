/**
 * Deterministic shuffles seeded by the attempt id: the same attempt always shows the same order (refresh-safe), and
 * different attempts get different orders.
 */

/** 32-bit string hash (xmur3). */
function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/** mulberry32 PRNG in [0, 1). */
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates with a seeded generator. Returns a new array. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  const rand = prng(hashSeed(seed));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

export interface OrderInput {
  id: string;
  kind: string;
  optionCount: number;
}

/**
 * Question order and per-question option order for an attempt. True/false options never shuffle (True stays first).
 */
export function attemptOrder(
  questions: readonly OrderInput[],
  options: { shuffleQuestions: boolean; shuffleOptions: boolean; seed: string },
): { questionOrder: string[]; optionOrders: Record<string, number[]> } {
  const ids = questions.map((q) => q.id);
  const questionOrder = options.shuffleQuestions ? seededShuffle(ids, `${options.seed}:q`) : ids;
  const optionOrders: Record<string, number[]> = {};
  for (const q of questions) {
    const natural = Array.from({ length: q.optionCount }, (_, i) => i);
    optionOrders[q.id] =
      options.shuffleOptions && q.kind !== 'true_false' && q.optionCount > 1
        ? seededShuffle(natural, `${options.seed}:o:${q.id}`)
        : natural;
  }
  return { questionOrder, optionOrders };
}
