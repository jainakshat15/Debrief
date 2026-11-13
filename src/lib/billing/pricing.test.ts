import { describe, expect, it } from 'vitest';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { DEFAULT_PRICING_SETTINGS, priceFor } from './pricing';

describe('priceFor', () => {
  const settings = { ...DEFAULT_PRICING_SETTINGS, baseFeePaise: 29_900, prices: { quizzes: 30_000 } };

  it('prices a selection plus the base fee, using admin prices over defaults', () => {
    const b = priceFor(['quizzes'], settings);
    expect(b.lines).toEqual([
      {
        key: 'content_library',
        name: FEATURE_CATALOG.content_library.name,
        pricePaise: 19_900,
        autoAdded: true,
      },
      { key: 'quizzes', name: FEATURE_CATALOG.quizzes.name, pricePaise: 30_000, autoAdded: false },
    ]);
    expect(b.featuresPaise).toBe(49_900);
    expect(b.subtotalPaise).toBe(79_800);
    expect(b.totalPaise).toBe(79_800);
  });

  it('adds tax in basis points', () => {
    const b = priceFor(['messaging'], { ...settings, taxRateBps: 1800 });
    expect(b.subtotalPaise).toBe(29_900 + 14_900);
    expect(b.taxPaise).toBe(Math.round((44_800 * 1800) / 10_000));
    expect(b.totalPaise).toBe(b.subtotalPaise + b.taxPaise);
  });

  it('counts each dependency once', () => {
    const b = priceFor(['class_qa', 'attendance', 'summaries'], settings);
    expect(b.lines.map((l) => l.key)).toEqual([
      'scheduling',
      'recording',
      'attendance',
      'summaries',
      'class_qa',
    ]);
  });

  it('empty selection costs the base fee', () => {
    expect(priceFor([], settings)).toMatchObject({ lines: [], totalPaise: 29_900 });
  });
});
