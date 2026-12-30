import { describe, expect, it } from 'vitest';
import { LAPTOPS, llmFit, suggestedLlm } from './llm-fit';
import { LLMS } from './llms';

const pc = (ramGb: number, realCores: number, appleChip = false) => ({ ramGb, realCores, appleChip });
const best = (...a: Parameters<typeof pc>) => suggestedLlm(LLMS, pc(...a))?.id ?? null;

describe('which model for which laptop', () => {
  it('suggests what the research found', () => {
    expect(best(3.8, 2)).toBeNull();
    expect(best(7.7, 2)).toBeNull();
    expect(best(7.7, 4)).toBe('ai-quick');
    expect(best(15.7, 4)).toBe('ai-quick');
    expect(best(15.7, 8)).toBe('ai-balanced');
    expect(best(31.6, 10)).toBe('ai-max');
    expect(best(8, 8, true)).toBe('ai-quick');
    expect(best(16, 8, true)).toBe('ai-balanced');
    expect(best(32, 10, true)).toBe('ai-max');
  });
  it('never offers what does not fit in memory', () => {
    for (const { pc: laptop } of LAPTOPS)
      for (const m of LLMS)
        if (laptop.ramGb * 1e9 < m.size * 1.3) expect(llmFit(m, laptop), `${m.id} on ${laptop.ramGb} GB`).toBe('too_big');
  });
  it('does not show the original names or addresses', () => {
    expect(JSON.stringify(LLMS)).not.toMatch(/gemma|qwen|http|gguf/i);
  });
});
