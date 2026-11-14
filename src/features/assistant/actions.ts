'use server';

import { defineAction, noInput } from '@/lib/actions';
import { actionIdSchema, updateActionSchema } from './schemas';
import { cancelAction, confirmAction, updateActionInput } from './server/proposals';
import { archiveThreads } from './server/threads';

/**
 * Assistant actions. Each runs with a fresh TeacherContext (the wrapper re-resolves the teacher's effective features
 * on every call), so "Do it" re-checks the action's feature at confirm time.
 */

/** "Do it" on a confirm card. */
export const confirmAssistantAction = defineAction({
  name: 'assistant.confirm',
  auth: 'teacher',
  feature: 'assistant',
  input: actionIdSchema,
  handler: async ({ actionId }, ctx) => confirmAction(ctx, actionId),
});

export const cancelAssistantAction = defineAction({
  name: 'assistant.cancel',
  auth: 'teacher',
  feature: 'assistant',
  input: actionIdSchema,
  handler: async ({ actionId }, ctx) => cancelAction(ctx, actionId),
});

/** "Change" → Save on a confirm card. */
export const updateAssistantAction = defineAction({
  name: 'assistant.update',
  auth: 'teacher',
  feature: 'assistant',
  input: updateActionSchema,
  handler: async ({ actionId, input }, ctx) => updateActionInput(ctx, actionId, input),
});

/** "New chat": archives the current conversation. */
export const clearAssistantHistoryAction = defineAction({
  name: 'assistant.clear',
  auth: 'teacher',
  feature: 'assistant',
  input: noInput,
  handler: async (_input, ctx) => archiveThreads(ctx),
});
