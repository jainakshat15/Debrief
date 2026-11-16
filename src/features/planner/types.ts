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
  /** Pre-class material (content library item) shared with the class when the row is scheduled. */
  materialItemId?: string | null;
  /** Set once scheduled. */
  classId: string | null;
}

export type RowProblem =
  | {
      kind: 'missing' | 'past' | 'holiday';
      severity: 'block';
      message: string;
      withId?: undefined;
      withTitle?: undefined;
    }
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

/** Video platforms the plan's classes run on ("Other link" = any https link; nothing records it automatically). */
export const PLAN_PLATFORMS = ['google_meet', 'zoom', 'teams', 'other'] as const;
export type PlanPlatform = (typeof PLAN_PLATFORMS)[number];

/** A library item that can be attached to a row (title and type label for the chip). */
export interface PlanMaterial {
  id: string;
  title: string;
  typeLabel: string;
  draft: boolean;
}
