'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { zId } from '@/lib/validation';
import { ensureDigestScheduled } from './jobs';
import { dismissNotification, markNotificationsRead, restoreDismissed } from './server/inbox';
import { saveDailyDigest, savePreference } from './server/preferences';

/**
 * Notification actions act only on the caller's own rows. `auth: 'user'` because the bell is in every shell
 * (teacher and student); the wrapper checks the platform switch and the inbox hides rows whose feature is off.
 */
export const markNotificationsReadAction = defineAction({
  name: 'notifications.markRead',
  auth: 'user',
  feature: 'notifications',
  input: z.object({ ids: z.union([z.array(zId('ntf')).min(1).max(500), z.literal('all')]) }),
  handler: async ({ ids }, ctx) => ({ marked: await markNotificationsRead(ctx.userId, ids) }),
});

export const dismissNotificationAction = defineAction({
  name: 'notifications.dismiss',
  auth: 'user',
  feature: 'notifications',
  input: z.object({ id: zId('ntf') }),
  handler: async ({ id }, ctx) => ({ dismissed: await dismissNotification(ctx.userId, id) }),
});

export const restoreDismissedAction = defineAction({
  name: 'notifications.restore',
  auth: 'user',
  feature: 'notifications',
  input: z.object({}).strict(),
  handler: async (_input, ctx) => ({ restored: await restoreDismissed(ctx.userId) }),
});

export const savePreferenceAction = defineAction({
  name: 'notifications.savePreference',
  auth: 'user',
  feature: 'notifications',
  input: z.object({
    type: z.string().regex(/^[a-z_]+(\.[a-z_]+)?$/, 'Unknown notification type'),
    inApp: z.boolean(),
    email: z.boolean(),
  }),
  handler: async (input, ctx) => {
    await savePreference(ctx.userId, input);
    return input;
  },
});

export const saveDailyDigestAction = defineAction({
  name: 'notifications.saveDigest',
  auth: 'user',
  feature: 'notifications',
  input: z.object({ dailyDigest: z.boolean() }),
  handler: async ({ dailyDigest }, ctx) => {
    await saveDailyDigest(ctx.userId, dailyDigest);
    if (dailyDigest) await ensureDigestScheduled();
    return { dailyDigest };
  },
});
