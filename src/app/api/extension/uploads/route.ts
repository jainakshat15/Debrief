import { startExtensionUpload } from '@/features/recording';
import { extensionUploadSchema } from '@/features/recording/schemas';
import { defineRoute } from '@/lib/routes';

/** A one-time link the class recorder uploads the video to (straight into the teacher's Google Drive). */
export const POST = defineRoute({
  name: 'recording.extension_upload',
  auth: 'teacher',
  feature: 'recording',
  body: extensionUploadSchema,
  handler: async ({ body, ctx }) => startExtensionUpload(ctx, body),
});
