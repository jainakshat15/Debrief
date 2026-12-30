import { recordingsToTranscribe } from '@/features/recording';
import { defineRoute } from '@/lib/routes';

/** Finished recordings that still need a transcript, for the desktop app. */
export const GET = defineRoute({
  name: 'recording.desktop_list',
  auth: 'teacher',
  feature: 'recording',
  handler: async ({ ctx }) => recordingsToTranscribe(ctx),
});
