'use server';

import { defineAction } from '@/lib/actions';
import {
  createItemSchema,
  deleteItemsSchema,
  itemIdSchema,
  moveItemsSchema,
  progressSchema,
  shareSchema,
  unshareSchema,
  updateItemSchema,
} from './schemas';
import { createItem, deleteItems, duplicateItem, moveItems, updateItem } from './server/items';
import { shareItems, unshare } from './server/shares';
import { setStudentProgress } from './server/student';

export const createItemAction = defineAction({
  name: 'content_library.createItem',
  auth: 'teacher',
  feature: 'content_library',
  input: createItemSchema,
  handler: (input, ctx) => createItem(ctx, input),
});

export const updateItemAction = defineAction({
  name: 'content_library.updateItem',
  auth: 'teacher',
  feature: 'content_library',
  input: updateItemSchema,
  handler: (input, ctx) => updateItem(ctx, input),
});

export const deleteItemsAction = defineAction({
  name: 'content_library.deleteItems',
  auth: 'teacher',
  feature: 'content_library',
  input: deleteItemsSchema,
  handler: (input, ctx) => deleteItems(ctx, input.itemIds),
});

export const moveItemsAction = defineAction({
  name: 'content_library.moveItems',
  auth: 'teacher',
  feature: 'content_library',
  input: moveItemsSchema,
  handler: (input, ctx) => moveItems(ctx, input),
});

export const duplicateItemAction = defineAction({
  name: 'content_library.duplicateItem',
  auth: 'teacher',
  feature: 'content_library',
  input: itemIdSchema,
  handler: (input, ctx) => duplicateItem(ctx, input.itemId),
});

export const shareAction = defineAction({
  name: 'content_library.share',
  auth: 'teacher',
  feature: 'content_library',
  input: shareSchema,
  handler: (input, ctx) => shareItems(ctx, input),
});

export const unshareAction = defineAction({
  name: 'content_library.unshare',
  auth: 'teacher',
  feature: 'content_library',
  input: unshareSchema,
  handler: (input, ctx) => unshare(ctx, input.shareId),
});

export const setProgressAction = defineAction({
  name: 'content_library.setProgress',
  auth: 'student',
  feature: 'content_library',
  input: progressSchema,
  handler: async (input, ctx) => {
    await setStudentProgress(ctx, input.itemId, input.status);
    return { status: input.status };
  },
});
