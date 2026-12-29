import { extensionSession } from '@/features/recording';
import { defineRoute } from '@/lib/routes';

/** Who is signed in, their Drive and nearby classes, for the class recorder extension. */
export const GET = defineRoute({
  name: 'recording.extension_session',
  auth: 'teacher',
  handler: async ({ ctx }) => extensionSession(ctx),
});
