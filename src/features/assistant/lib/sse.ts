import type { AssistantStreamEvent } from './types';

/**
 * Server-Sent Events framing for the assistant stream. Same wire format as `toSSE` in `@/lib/ai`
 * (`event: <type>\ndata: <json>\n\n`), extended with the assistant's own event types (thread, tool, action).
 */
export function encodeSSE(event: AssistantStreamEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

const TYPES = new Set<AssistantStreamEvent['type']>(['thread', 'text', 'tool', 'action', 'error', 'done']);

function isStreamEvent(value: unknown): value is AssistantStreamEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof value.type === 'string' &&
    TYPES.has(value.type as AssistantStreamEvent['type'])
  );
}

/** Incremental parser: feed decoded text chunks, get complete events. Ignores comments and unknown events. */
export function createSSEParser(onEvent: (event: AssistantStreamEvent) => void) {
  let buffer = '';
  const flushBlock = (block: string) => {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (!data) return;
    try {
      const parsed: unknown = JSON.parse(data);
      if (isStreamEvent(parsed)) onEvent(parsed);
    } catch {
      // A malformed frame is skipped; the stream continues.
    }
  };
  return {
    feed(chunk: string) {
      buffer += chunk.replace(/\r\n/g, '\n');
      let at = buffer.indexOf('\n\n');
      while (at !== -1) {
        flushBlock(buffer.slice(0, at));
        buffer = buffer.slice(at + 2);
        at = buffer.indexOf('\n\n');
      }
    },
    end() {
      if (buffer.trim()) flushBlock(buffer);
      buffer = '';
    },
  };
}
