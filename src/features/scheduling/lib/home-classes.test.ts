import { describe, expect, it } from 'vitest';
import { homeClasses } from './home-classes';
import type { ClassPhase } from './status';

const T = { teacherId: 'usr_t', orgId: 'org_a' };
const day = 86_400_000;
const base = Date.UTC(2026, 10, 14, 12);
const c = (id: string, phase: ClassPhase, offsetDays: number, owner = T) => ({
  id,
  phase,
  startsAt: new Date(base + offsetDays * day),
  ...owner,
});

describe('homeClasses (student home "Your classes")', () => {
  it('puts live, then upcoming (soonest first), then the latest past classes; drops cancelled', () => {
    const list = [
      c('past-old', 'past', -10),
      c('up-later', 'upcoming', 5),
      c('cancelled', 'cancelled', 1),
      c('past-new', 'to_review', -1),
      c('up-soon', 'upcoming', 1),
      c('live', 'live', 0),
    ];
    expect(homeClasses(list, [T]).map((x) => x.id)).toEqual(['live', 'up-soon', 'up-later', 'past-new', 'past-old']);
  });

  it('shows at most three upcoming and fills up to five with recent classes', () => {
    const list = [1, 2, 3, 4].map((n) => c(`up${n}`, 'upcoming', n)).concat([-1, -2, -3].map((n) => c(`p${-n}`, 'past', n)));
    expect(homeClasses(list, [T]).map((x) => x.id)).toEqual(['up1', 'up2', 'up3', 'p1', 'p2']);
  });

  it('only keeps classes of the given teachers (scheduling + portal on)', () => {
    const other = { teacherId: 'usr_x', orgId: 'org_a' };
    const otherOrg = { teacherId: 'usr_t', orgId: 'org_b' };
    const list = [c('mine', 'upcoming', 1), c('theirs', 'upcoming', 1, other), c('elsewhere', 'upcoming', 1, otherOrg)];
    expect(homeClasses(list, [T]).map((x) => x.id)).toEqual(['mine']);
    expect(homeClasses(list, [])).toEqual([]);
  });
});
