import type { Clash } from '@/features/scheduling';

/** Planner types shared by the server and the planner table (client). */

export interface PlanRow {
  /** Plan item id once saved. */
  id?: string;
  /** Stable client key (React lists); equals `id` for saved rows. */
  key: string;
  title: string;
  subjectId: string | null;
  chapterId: string | null;
  topicId: string | null;
  date: string | null;
  time: string | null;
  durationMin: number;
  batchIds: string[];
  studentIds: string[];
  note: string | null;
  /** Set once scheduled. */
  classId: string | null;
}

export type RowProblem =
  | { kind: 'missing' | 'past' | 'holiday'; severity: 'block'; message: string; withId?: undefined; withTitle?: undefined }
  | Clash;

export interface RowCheck {
  key: string;
  problems: RowProblem[];
  /** Ready to schedule: not yet scheduled and no blocking problem. */
  ready: boolean;
}

export interface PlanSummary {
  id: string;
  name: string;
  rows: number;
  scheduled: number;
  updatedAt: string;
  firstDate: string | null;
  lastDate: string | null;
}

export interface Holiday {
  date: string;
  label: string;
}
