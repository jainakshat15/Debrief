import type { JobDefinition } from '@/lib/jobs';
import { autoCompleteJob, classReminderJob } from './server/jobs';

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [classReminderJob, autoCompleteJob];
