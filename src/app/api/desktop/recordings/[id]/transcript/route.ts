import { z } from 'zod';
import { saveDesktopTranscript, teacherContextForTab } from '@/features/recording';
import { desktopTranscriptSchema } from '@/features/recording/schemas';
import { defineRoute } from '@/lib/routes';
import { zId } from '@/lib/validation';

/** The desktop app finished turning a recording into text. */
export const POST = defineRoute({
  name: 'recording.desktop_transcript',
  // Whether they teach there is checked for the recording's own workspace.
  auth: 'user',
  params: z.object({ id: zId('rec') }),
  /** The recording's workspace: the teacher may have switched to another one meanwhile. */
  query: z.object({ org: zId('org') }),
  body: desktopTranscriptSchema,
  // Vercel accepts 4.5 MB; a 6-hour class is about 3 MB.
  maxBodyBytes: 4 * 1024 * 1024,
  handler: async ({ params, body, query }) => saveDesktopTranscript(await teacherContextForTab(query.org), params.id, body),
});
