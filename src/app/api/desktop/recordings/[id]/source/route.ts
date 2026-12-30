import { z } from 'zod';
import { recordingSource, teacherContextForTab } from '@/features/recording';
import { defineRoute } from '@/lib/routes';
import { zId } from '@/lib/validation';

/** Where the desktop app downloads one recording from (a POST: the answer holds a short-lived key). */
export const POST = defineRoute({
  name: 'recording.desktop_source',
  // Whether they teach there is checked for the recording's own workspace.
  auth: 'user',
  params: z.object({ id: zId('rec') }),
  /** The recording's workspace: the teacher may have switched to another one meanwhile. */
  query: z.object({ org: zId('org') }),
  handler: async ({ params, query }) => recordingSource(await teacherContextForTab(query.org), params.id),
});
