'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { track } from '@/lib/usage';
import { zId } from '@/lib/validation';
import { leaveBatch } from './server/home';

/** Student leaves one of their batches (from the "Your batches" block on /learn). */
export const leaveBatchAction = defineAction({
  name: 'student_portal.leaveBatch',
  auth: 'student',
  feature: 'student_portal',
  input: z.object({ batchId: zId('bat') }),
  handler: async ({ batchId }, ctx) => {
    const res = await leaveBatch(ctx, batchId);
    await track(ctx, 'student_portal.left_batch', { batchId });
    return res;
  },
});
