import type { JobDefinition } from '@/lib/jobs';
import { remindJob } from './server/reminders';

/** Background jobs of this module (defineJob). Aggregated in src/features/jobs.ts. */
export const jobs: readonly JobDefinition[] = [remindJob];
