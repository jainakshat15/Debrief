/**
 * Public API of the assistant feature. Other features contribute tools through their own `assistant.ts` (manifest
 * `assistantTools`); they never need to import the assistant.
 */
export { manifest } from './manifest';
export type { ActionView, AssistantStreamEvent, ChatMessage, ThreadView } from './lib/types';
