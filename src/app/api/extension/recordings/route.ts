import { completeExtensionRecording } from '@/features/recording';
import { extensionRecordingSchema } from '@/features/recording/schemas';
import { defineRoute } from '@/lib/routes';

/** The video is in Drive: store the recording and who spoke when. */
export const POST = defineRoute({
  name: 'recording.extension_complete',
  auth: 'teacher',
  feature: 'recording',
  body: extensionRecordingSchema,
  maxBodyBytes: 4 * 1024 * 1024,
  handler: async ({ body, ctx }) => completeExtensionRecording(ctx, body),
});
