import { addDaysToKey, clashesFor, weekdayOf, type Slot } from '@/features/scheduling';
import type { PlanRow, RowCheck, RowProblem } from '../types';
import { fromZonedDateTime } from '@/lib/dates';

/** Planner logic (pure; server side because it uses scheduling's public API): spread topics over class days, then check every row. */

export interface DistributeInput {
  startDate: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekdays: readonly number[];
  time: string;
  durationMin: number;
  topics: readonly { id: string | null; name: string; chapterId: string | null; subjectId: string | null }[];
  batchIds: readonly string[];
  /** Dates to skip ("YYYY-MM-DD"). */
  holidays?: ReadonlySet<string>;
  /** Dates already taken by another row of this plan for the same batches. */
  taken?: ReadonlySet<string>;
  /** Safety cap on how far ahead to look. */
  maxDays?: number;
}

let keySeq = 0;
export const newRowKey = () => `row_${Date.now().toString(36)}_${(keySeq++).toString(36)}`;

/** One row per topic, on the next class day on/after startDate, skipping holidays and taken days. */
export function distributeTopics(input: DistributeInput): PlanRow[] {
  const days = new Set(input.weekdays.length ? input.weekdays : [weekdayOf(input.startDate)]);
  const rows: PlanRow[] = [];
  let date = input.startDate;
  const limit = input.maxDays ?? 730;
  for (const topic of input.topics) {
    let guard = 0;
    while (
      (!days.has(weekdayOf(date)) || input.holidays?.has(date) || input.taken?.has(date)) &&
      guard++ < limit
    )
      date = addDaysToKey(date, 1);
    if (guard >= limit) break;
    rows.push({
      key: newRowKey(),
      title: topic.name,
      subjectId: topic.subjectId,
      chapterId: topic.chapterId,
      topicId: topic.id,
      date,
      time: input.time,
      durationMin: input.durationMin,
      batchIds: [...input.batchIds],
      studentIds: [],
      note: null,
      classId: null,
    });
    date = addDaysToKey(date, 1);
  }
  return rows;
}

/**
 * Checks rows against each other, existing classes and holidays. A batch booked twice at the same time (in the plan
 * or by a scheduled class) blocks the row; teaching two things at once is a warning.
 */
export function checkRows(
  rows: readonly PlanRow[],
  options: {
    teacherId: string;
    timeZone: string;
    existing: readonly Slot[];
    holidays: ReadonlyMap<string, string>;
    batchNames?: ReadonlyMap<string, string>;
    now?: Date;
  },
): RowCheck[] {
  const now = options.now ?? new Date();
  const slots = new Map<string, Slot>();
  for (const r of rows) {
    if (!r.date || !r.time || r.classId) continue;
    slots.set(r.key, {
      id: r.key,
      title: r.title || 'Untitled class',
      start: fromZonedDateTime(r.date, r.time, options.timeZone),
      durationMin: r.durationMin,
      teacherId: options.teacherId,
      batchIds: r.batchIds,
      studentIds: r.studentIds,
    });
  }
  const planSlots = [...slots.values()];
  return rows.map((r) => {
    const problems: RowProblem[] = [];
    if (r.classId) return { key: r.key, problems, ready: false };
    if (!r.title.trim()) problems.push({ kind: 'missing', severity: 'block', message: 'Add a title or pick a topic.' });
    if (!r.date || !r.time) problems.push({ kind: 'missing', severity: 'block', message: 'Pick a date and time.' });
    if (r.batchIds.length === 0 && r.studentIds.length === 0)
      problems.push({ kind: 'missing', severity: 'block', message: 'Pick a batch or students.' });
    const slot = slots.get(r.key);
    if (slot) {
      if (slot.start.getTime() < now.getTime()) problems.push({ kind: 'past', severity: 'block', message: 'This time has passed.' });
      const holiday = r.date ? options.holidays.get(r.date) : undefined;
      if (holiday) problems.push({ kind: 'holiday', severity: 'block', message: `${holiday} (day off).` });
      problems.push(...clashesFor(slot, options.existing, options.batchNames));
      for (const c of clashesFor(slot, planSlots, options.batchNames))
        problems.push({ ...c, message: c.message.replace('already has', 'is booked twice in this plan:') });
    }
    return { key: r.key, problems, ready: !problems.some((p) => p.severity === 'block') };
  });
}
