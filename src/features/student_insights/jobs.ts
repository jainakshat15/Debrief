import type { JobDefinition, ScheduleDefinition } from '@/lib/jobs';
import { computeFlagsJob, nightlySchedule, nightlySweepJob } from './server/jobs';

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [computeFlagsJob, nightlySweepJob];

/** Recurring jobs of this module (defineSchedule). Aggregated in src/features/jobs.ts. */
export const schedules: readonly ScheduleDefinition[] = [nightlySchedule];
