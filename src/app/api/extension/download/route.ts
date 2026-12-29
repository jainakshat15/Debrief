import { recorderZip } from '@/features/recording';
import { defineRoute } from '@/lib/routes';

/** The class recorder extension, set up for this website. */
export const GET = defineRoute({
  name: 'recording.extension_download',
  auth: 'teacher',
  feature: 'recording',
  handler: async () =>
    new Response(new Uint8Array(await recorderZip()), {
      headers: {
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="debrief-recorder.zip"',
        'cache-control': 'no-store',
      },
    }),
});
