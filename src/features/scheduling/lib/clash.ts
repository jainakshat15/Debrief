/**
 * Clash detection (pure). Two sessions clash when their time ranges overlap AND they share a batch or a student
 * (blocking — a batch can't be in two classes at once), or when the same teacher teaches both (warning).
 */

export interface Slot {
  id: string;
  title: string;
  start: Date;
  durationMin: number;
  teacherId: string;
  batchIds: readonly string[];
  studentIds?: readonly string[];
}

export type ClashKind = 'batch' | 'student' | 'teacher' | 'holiday';

export interface Clash {
  kind: ClashKind;
  /** Blocking clashes stop scheduling; warnings don't. */
  severity: 'block' | 'warn';
  withId: string;
  withTitle: string;
  message: string;
}

export function overlaps(a: { start: Date; durationMin: number }, b: { start: Date; durationMin: number }) {
  const a0 = a.start.getTime();
  const a1 = a0 + a.durationMin * 60_000;
  const b0 = b.start.getTime();
  const b1 = b0 + b.durationMin * 60_000;
  return a0 < b1 && b0 < a1;
}

/** Clashes of `slot` against `others` (the slot itself is skipped by id). */
export function clashesFor(slot: Slot, others: readonly Slot[], batchNames: ReadonlyMap<string, string> = new Map()) {
  const out: Clash[] = [];
  for (const o of others) {
    if (o.id === slot.id || !overlaps(slot, o)) continue;
    const sharedBatch = slot.batchIds.find((b) => o.batchIds.includes(b));
    const sharedStudent = (slot.studentIds ?? []).find((s) => (o.studentIds ?? []).includes(s));
    if (sharedBatch) {
      out.push({
        kind: 'batch',
        severity: 'block',
        withId: o.id,
        withTitle: o.title,
        message: `${batchNames.get(sharedBatch) ?? 'This batch'} already has “${o.title}” at this time.`,
      });
    } else if (sharedStudent) {
      out.push({
        kind: 'student',
        severity: 'block',
        withId: o.id,
        withTitle: o.title,
        message: `A student in this class is already in “${o.title}” at this time.`,
      });
    } else if (o.teacherId === slot.teacherId) {
      out.push({
        kind: 'teacher',
        severity: 'warn',
        withId: o.id,
        withTitle: o.title,
        message: `You're teaching “${o.title}” at the same time.`,
      });
    }
  }
  return out;
}

export function hasBlockingClash(clashes: readonly Clash[]): boolean {
  return clashes.some((c) => c.severity === 'block');
}
