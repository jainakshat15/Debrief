import { z } from 'zod';
import { recordingMedia } from '@/features/recording';
import { defineRoute } from '@/lib/routes';
import { zId } from '@/lib/validation';

/**
 * Plays a class recorder video from the teacher's Google Drive (the teacher, or students it is shared with). Like
 * /api/files/[id] it has no `feature`: whether recording is on depends on the class's teacher, not on the caller, so
 * `recordingMedia` checks it for the recording's owner.
 */
export const GET = defineRoute({
  name: 'recording.media',
  auth: 'user',
  params: z.object({ id: zId('rec') }),
  handler: async ({ params, ctx, request }) => recordingMedia(ctx.viewer, params.id, request),
});
