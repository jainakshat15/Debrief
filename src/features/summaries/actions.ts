'use server';

import { defineAction } from '@/lib/actions';
import { fromZonedDateTime } from '@/lib/dates';
import { addActionItem, deleteActionItem, setActionItemDone } from './server/action-items';
import {
  actionItemDoneSchema,
  actionItemRefSchema,
  addActionItemSchema,
  classIdentitySchema,
  classRefSchema,
  publishSchema,
  regenerateSchema,
  reviewSchema,
  updateSummarySchema,
  updateTopicSchema,
  versionRefSchema,
} from './schemas';
import {
  getVersion,
  publishSummary,
  regenerate,
  restoreVersion,
  submitReview,
  unpublishSummary,
  updateClassIdentity,
  updateSummaryText,
  updateTopic,
} from './server/service';

/** Quick review step 1 "Who and what was this class?" (syllabus on; saved through scheduling's updateClass). */
export const updateClassIdentityAction = defineAction({
  name: 'summaries.updateClassIdentity',
  auth: 'teacher',
  feature: 'summaries',
  input: classIdentitySchema,
  handler: async (input, ctx) => updateClassIdentity(ctx, input),
});

export const submitReviewAction = defineAction({
  name: 'summaries.submitReview',
  auth: 'teacher',
  feature: 'summaries',
  input: reviewSchema,
  handler: async (input, ctx) => submitReview(ctx, input),
});

export const regenerateAction = defineAction({
  name: 'summaries.regenerate',
  auth: 'teacher',
  feature: 'summaries',
  input: regenerateSchema,
  handler: async (input, ctx) => regenerate(ctx, input),
});

export const updateSummaryAction = defineAction({
  name: 'summaries.updateSummary',
  auth: 'teacher',
  feature: 'summaries',
  input: updateSummarySchema,
  handler: async (input, ctx) => updateSummaryText(ctx, input),
});

export const updateTopicAction = defineAction({
  name: 'summaries.updateTopic',
  auth: 'teacher',
  feature: 'summaries',
  input: updateTopicSchema,
  handler: async (input, ctx) => updateTopic(ctx, input),
});

export const publishSummaryAction = defineAction({
  name: 'summaries.publish',
  auth: 'teacher',
  feature: 'summaries',
  input: publishSchema,
  handler: async (input, ctx) => publishSummary(ctx, input),
});

export const unpublishSummaryAction = defineAction({
  name: 'summaries.unpublish',
  auth: 'teacher',
  feature: 'summaries',
  input: classRefSchema,
  handler: async ({ classId }, ctx) => unpublishSummary(ctx, classId),
});

export const getVersionAction = defineAction({
  name: 'summaries.getVersion',
  auth: 'teacher',
  feature: 'summaries',
  input: versionRefSchema,
  handler: async (input, ctx) => getVersion(ctx, input),
});

export const addActionItemAction = defineAction({
  name: 'summaries.addActionItem',
  auth: 'teacher',
  feature: 'summaries',
  input: addActionItemSchema,
  handler: async ({ dueDate, ...input }, ctx) =>
    addActionItem(ctx, { ...input, dueAt: dueDate ? fromZonedDateTime(dueDate, '23:59', ctx.timeZone) : null }),
});

export const setActionItemDoneAction = defineAction({
  name: 'summaries.setActionItemDone',
  auth: 'teacher',
  feature: 'summaries',
  input: actionItemDoneSchema,
  handler: async (input, ctx) => setActionItemDone(ctx, input),
});

export const deleteActionItemAction = defineAction({
  name: 'summaries.deleteActionItem',
  auth: 'teacher',
  feature: 'summaries',
  input: actionItemRefSchema,
  handler: async (input, ctx) => deleteActionItem(ctx, input),
});

export const restoreVersionAction = defineAction({
  name: 'summaries.restoreVersion',
  auth: 'teacher',
  feature: 'summaries',
  input: versionRefSchema,
  handler: async (input, ctx) => restoreVersion(ctx, input),
});
