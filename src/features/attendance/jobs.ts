import 'server-only';
import { z } from 'zod';
import { defineJob, type JobDefinition } from '@/lib/jobs';
import { zId } from '@/lib/validation';
import { computeAttendance } from './server/compute';

/** Works out attendance once a recording is imported (enqueued by the recording feature when attendance is on). */
export const computeAttendanceJob = defineJob({
  name: 'attendance.compute',
  feature: 'attendance',
  schema: z.object({ classId: zId('cls') }),
  maxAttempts: 5,
  handler: async ({ classId }) => computeAttendance(classId),
});

export const jobs: readonly JobDefinition[] = [computeAttendanceJob];
