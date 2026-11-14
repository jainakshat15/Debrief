import { describe, expect, it } from 'vitest';
import {
  addToScores,
  assignLevels,
  balanceChanges,
  balanceLevels,
  isBalanced,
  mergeScores,
  mixOf,
  mixText,
  overallLevel,
  shiftLevel,
  spread,
} from './lib';

const qs = (...levels: (string | null)[]) => levels.map((difficulty) => ({ difficulty }));

describe('difficulty mix', () => {
  it('counts levels and unset questions', () => {
    const mix = mixOf(qs('easy', 'easy', 'medium', 'hard', null, 'mixed'));
    expect(mix).toEqual({ easy: 2, medium: 1, hard: 1, none: 2 });
    expect(mixText(mix)).toBe('2 easy · 1 medium · 1 hard');
    expect(mixText(mixOf([]))).toBe('');
  });

  it('works out the overall level from the average', () => {
    expect(overallLevel(qs('easy', 'easy', 'medium'))).toBe('easy');
    expect(overallLevel(qs('easy', 'medium', 'hard'))).toBe('medium');
    expect(overallLevel(qs('hard', 'hard', 'medium'))).toBe('hard');
    expect(overallLevel(qs(null, null))).toBeNull();
  });
});

describe('spread and assign', () => {
  it('spreads about 30 / 40 / 30 from easy to hard', () => {
    expect(spread(10)).toEqual([
      'easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard',
    ]);
    expect(spread(1)).toEqual(['medium']);
    expect(spread(0)).toEqual([]);
    expect(mixOf(spread(7).map((difficulty) => ({ difficulty })))).toEqual({ easy: 2, medium: 3, hard: 2, none: 0 });
  });

  it('assigns one level or a spread for mixed', () => {
    expect(assignLevels(3, 'hard')).toEqual(['hard', 'hard', 'hard']);
    expect(assignLevels(3, 'mixed')).toEqual(['easy', 'medium', 'hard']);
    expect(assignLevels(2, null)).toEqual(['easy', 'hard']);
  });
});

describe('balance difficulty', () => {
  it('reaches the target mix keeping relative order', () => {
    const items = qs('hard', 'hard', 'hard', 'hard', 'easy', 'hard', 'hard', 'hard', 'hard', 'hard');
    const next = balanceLevels(items);
    expect(mixOf(next.map((difficulty) => ({ difficulty })))).toEqual({ easy: 3, medium: 4, hard: 3, none: 0 });
    // The one easy question stays easy (it was the easiest).
    expect(next[4]).toBe('easy');
    expect(isBalanced(next.map((difficulty) => ({ difficulty })))).toBe(true);
  });

  it('changes nothing when already balanced', () => {
    const items = spread(10).map((difficulty) => ({ difficulty }));
    expect(balanceChanges(items)).toBe(0);
    expect(isBalanced(items)).toBe(true);
  });

  it('treats unset as medium', () => {
    expect(isBalanced(qs(null, null, null))).toBe(false);
    expect(balanceLevels(qs(null, 'easy', null))).toEqual(['medium', 'easy', 'hard']);
  });

  it('shifts levels and clamps', () => {
    expect(shiftLevel('easy', -1)).toBe('easy');
    expect(shiftLevel('easy', 1)).toBe('medium');
    expect(shiftLevel('hard', 1)).toBe('hard');
    expect(shiftLevel(null, -1)).toBe('easy');
  });
});

describe('score by difficulty', () => {
  it('adds and merges answers per level', () => {
    let s = addToScores({}, 'easy', true);
    s = addToScores(s, 'easy', false);
    s = addToScores(s, 'hard', true);
    s = addToScores(s, null, true);
    expect(s).toEqual({ easy: { right: 1, total: 2 }, hard: { right: 1, total: 1 } });
    expect(mergeScores(s, { easy: { right: 2, total: 2 }, medium: { right: 0, total: 1 } })).toEqual({
      easy: { right: 3, total: 4 },
      hard: { right: 1, total: 1 },
      medium: { right: 0, total: 1 },
    });
  });
});
