import type { Db } from '@/lib/db';

/**
 * Demo data contract. `scripts/seed.ts` creates the core world (users, workspaces, rosters, batches, syllabus,
 * classes) and then calls every module's `seed` (src/features/<key>/seed.ts) in registry order with this context.
 * Feature seeds must be idempotent-safe on a fresh database and only insert into their own tables.
 */
export interface SeedTeacher {
  key: 'priya' | 'rahul' | 'fatima' | 'elena';
  userId: string;
  name: string;
  email: string;
  personalOrgId: string;
}

export interface SeedStudent {
  key: string;
  name: string;
  email: string;
  /** null when the student is on a roster but has no account. */
  userId: string | null;
  /** Roster ids per workspace: orgId → students.id */
  rosterIds: Record<string, string>;
}

export interface SeedBatch {
  key: string;
  batchId: string;
  orgId: string;
  name: string;
  teacherId: string;
  studentKeys: string[];
}

export interface SeedTopic {
  key: string;
  topicId: string;
  name: string;
}

export interface SeedChapter {
  key: string;
  chapterId: string;
  name: string;
  topics: SeedTopic[];
}

export interface SeedSubject {
  key: string;
  subjectId: string;
  orgId: string;
  ownerId: string;
  name: string;
  chapters: SeedChapter[];
}

export interface SeedClass {
  key: string;
  classId: string;
  orgId: string;
  teacherId: string;
  title: string;
  status: string;
  startsAt: Date;
  batchKeys: string[];
}

export interface SeedWorld {
  now: Date;
  admin: { userId: string; email: string };
  institute: { orgId: string; slug: string; name: string; ownerId: string };
  teachers: SeedTeacher[];
  students: SeedStudent[];
  batches: SeedBatch[];
  subjects: SeedSubject[];
  classes: SeedClass[];
}

export interface FeatureSeedContext {
  db: Db;
  world: SeedWorld;
  log: (message: string) => void;
}

export type FeatureSeed = (ctx: FeatureSeedContext) => Promise<void>;
