import { describe, expect, it } from 'vitest';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS } from '@/lib/features/keys';
import { DEFAULT_PRICING_SETTINGS, priceFor, starterPack } from './pricing';

describe('priceFor', () => {
  const settings = { ...DEFAULT_PRICING_SETTINGS, baseFeePaise: 29_900, prices: { quizzes: 30_000 } };

  it('prices a selection plus the base fee, using admin prices over defaults', () => {
    const b = priceFor(['quizzes'], settings);
    expect(b.lines).toEqual([
      {
        key: 'content_library',
        name: FEATURE_CATALOG.content_library.name,
        pricePaise: 0,
        autoAdded: true,
      },
      { key: 'quizzes', name: FEATURE_CATALOG.quizzes.name, pricePaise: 30_000, autoAdded: false },
    ]);
    expect(b.featuresPaise).toBe(30_000);
    expect(b.subtotalPaise).toBe(59_900);
    expect(b.totalPaise).toBe(59_900);
  });

  it('adds tax in basis points', () => {
    const b = priceFor(['messaging'], { ...settings, prices: { messaging: 14_900 }, taxRateBps: 1800 });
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

  it('charges the base fee only with a paid feature', () => {
    expect(priceFor([], settings)).toMatchObject({ lines: [], basePaise: 0, totalPaise: 0 });
    expect(priceFor(['recording', 'attendance'], settings)).toMatchObject({ basePaise: 0, totalPaise: 0 });
    expect(priceFor(['summaries'], settings).basePaise).toBe(29_900);
  });

  it('puts everything except the AI features in the free starter pack', () => {
    const pack = starterPack(FEATURE_KEYS, DEFAULT_PRICING_SETTINGS);
    expect(FEATURE_KEYS.filter((k) => !pack.includes(k)).sort()).toEqual(['ai_content', 'assistant', 'class_qa', 'summaries']);
    expect(priceFor(pack, DEFAULT_PRICING_SETTINGS).totalPaise).toBe(0);
    // A feature someone can't turn on takes the ones that need it with it.
    expect(starterPack(FEATURE_KEYS.filter((k) => k !== 'scheduling'), DEFAULT_PRICING_SETTINGS)).not.toContain('recording');
    // An admin who prices a feature takes it out of the pack.
    expect(starterPack(FEATURE_KEYS, settings)).not.toContain('quizzes');
  });
});
