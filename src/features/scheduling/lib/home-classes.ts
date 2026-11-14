import type { ClassPhase } from './status';

interface HomeClassLike {
  teacherId: string;
  orgId: string;
  phase: ClassPhase;
  startsAt: Date;
}

/**
 * Picks the classes for the student home's "Your classes": only classes of the given (teacher, workspace) owners
 * (those with scheduling + the student portal on), live then upcoming classes first (soonest first, up to three),
 * then the most recent past ones, `max` in total. Cancelled classes are left out.
 */
export function homeClasses<T extends HomeClassLike>(
  list: readonly T[],
  owners: readonly { teacherId: string; orgId: string }[],
  max = 5,
): T[] {
  const ok = new Set(owners.map((o) => `${o.teacherId}|${o.orgId}`));
  const mine = list.filter((c) => ok.has(`${c.teacherId}|${c.orgId}`) && c.phase !== 'cancelled');
  const soonest = (a: T, b: T) => a.startsAt.getTime() - b.startsAt.getTime();
  const next = [
    ...mine.filter((c) => c.phase === 'live').sort(soonest),
    ...mine.filter((c) => c.phase === 'upcoming').sort(soonest),
  ].slice(0, Math.min(3, max));
  const recent = mine
    .filter((c) => c.phase === 'past' || c.phase === 'to_review')
    .sort((a, b) => soonest(b, a))
    .slice(0, Math.max(0, max - next.length));
  return [...next, ...recent];
}
