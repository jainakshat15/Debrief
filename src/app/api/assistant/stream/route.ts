import { encodeSSE } from '@/features/assistant/lib/sse';
import type { AssistantStreamEvent } from '@/features/assistant/lib/types';
import { streamBodySchema } from '@/features/assistant/schemas';
import { prepareTurn, runTurn } from '@/features/assistant/server/runtime';
import { defineRoute } from '@/lib/routes';

/** A turn can run a few model calls and tools; stop well before typical function limits. */
export const maxDuration = 300;

/**
 * Streams one assistant turn as Server-Sent Events (event types in docs/features/assistant.md).
 * Rate limits, a missing thread and validation errors return the normal JSON envelope before streaming starts.
 */
export const POST = defineRoute({
  name: 'assistant.stream',
  auth: 'teacher',
  feature: 'assistant',
  body: streamBodySchema,
  maxBodyBytes: 32 * 1024,
  handler: async ({ ctx, body, request }) => {
    const thread = await prepareTurn(ctx, body);
    // Say so ourselves before the host ends the request.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(285_000)]);
    const encoder = new TextEncoder();
    const sse = runTurn(ctx, thread, body, { signal }).pipeThrough(
      new TransformStream<AssistantStreamEvent, Uint8Array>({
        transform(event, controller) {
          controller.enqueue(encoder.encode(encodeSSE(event)));
        },
      }),
    );
    return new Response(sse, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store, no-transform',
        'x-accel-buffering': 'no',
      },
    });
  },
});
