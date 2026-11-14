'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import {
  aiBudgetSchema,
  bulkPricesSchema,
  createInstituteSchema,
  featureImpactSchema,
  jobIdSchema,
  pricingSettingsSchema,
  setFeatureBetaSchema,
  setFeatureNoteSchema,
  setFeaturePriceSchema,
  setFeatureStatusSchema,
  setInstitutePolicySchema,
  setInstituteStatusSchema,
  setTierActiveSchema,
  setUserAdminSchema,
  setUserSuspendedSchema,
  teacherBudgetSchema,
  testModelSchema,
  updateTierSchema,
  userIdSchema,
} from './schemas';
import {
  setTeacherBudget,
  setTierActive,
  testModel,
  updateAiBudget,
  updateTier,
} from './server/ai';
import {
  previewFeatureChange,
  setFeatureBeta,
  setFeatureNote,
  setFeaturePrices,
  setFeatureStatus,
} from './server/features';
import { createInstitute, setInstitutePolicy, setInstituteStatus } from './server/institutes';
import { cancelJob, retryJob } from './server/jobs';
import { getModelCatalog } from './server/models';
import { updatePricingSettings } from './server/pricing';
import { sendPasswordReset, setUserAdmin, setUserSuspended } from './server/users';

/** Admin console server actions. Every action is `auth: 'admin'` (non-admins get NOT_FOUND) and audited. */

function refresh(...paths: string[]) {
  for (const p of paths) revalidatePath(p);
}

// ---------------------------------------------------------------- features

export const previewFeatureChangeAction = defineAction({
  name: '_admin.previewFeatureChange',
  auth: 'admin',
  input: featureImpactSchema,
  handler: async (input) => previewFeatureChange(input),
});

export const setFeatureStatusAction = defineAction({
  name: '_admin.setFeatureStatus',
  auth: 'admin',
  input: setFeatureStatusSchema,
  handler: async (input, ctx) => {
    const out = await setFeatureStatus(ctx, input);
    refresh('/admin/features', '/admin');
    return out;
  },
});

export const setFeatureBetaAction = defineAction({
  name: '_admin.setFeatureBeta',
  auth: 'admin',
  input: setFeatureBetaSchema,
  handler: async (input, ctx) => {
    const out = await setFeatureBeta(ctx, input);
    refresh('/admin/features');
    return out;
  },
});

export const setFeaturePriceAction = defineAction({
  name: '_admin.setFeaturePrice',
  auth: 'admin',
  input: setFeaturePriceSchema,
  handler: async (input, ctx) => {
    const out = await setFeaturePrices(ctx, [input]);
    refresh('/admin/features', '/admin/pricing');
    return out;
  },
});

export const setFeaturePricesAction = defineAction({
  name: '_admin.setFeaturePrices',
  auth: 'admin',
  input: bulkPricesSchema,
  handler: async (input, ctx) => {
    const out = await setFeaturePrices(ctx, input.prices);
    refresh('/admin/features', '/admin/pricing');
    return out;
  },
});

export const setFeatureNoteAction = defineAction({
  name: '_admin.setFeatureNote',
  auth: 'admin',
  input: setFeatureNoteSchema,
  handler: async (input, ctx) => {
    await setFeatureNote(ctx, input);
    refresh('/admin/features');
    return { ok: true as const };
  },
});

// ---------------------------------------------------------------- pricing

export const updatePricingSettingsAction = defineAction({
  name: '_admin.updatePricingSettings',
  auth: 'admin',
  input: pricingSettingsSchema,
  handler: async (input, ctx) => {
    const out = await updatePricingSettings(ctx, input);
    refresh('/admin/pricing', '/admin');
    return out;
  },
});

// ---------------------------------------------------------------- AI

export const updateTierAction = defineAction({
  name: '_admin.updateTier',
  auth: 'admin',
  input: updateTierSchema,
  handler: async (input, ctx) => {
    const out = await updateTier(ctx, input);
    refresh('/admin/ai');
    return out;
  },
});

export const setTierActiveAction = defineAction({
  name: '_admin.setTierActive',
  auth: 'admin',
  input: setTierActiveSchema,
  handler: async (input, ctx) => {
    await setTierActive(ctx, input);
    refresh('/admin/ai');
    return { active: input.active };
  },
});

export const updateAiBudgetAction = defineAction({
  name: '_admin.updateAiBudget',
  auth: 'admin',
  input: aiBudgetSchema,
  handler: async (input, ctx) => {
    await updateAiBudget(ctx, input);
    refresh('/admin/ai', '/admin');
    return { ok: true as const };
  },
});

export const setTeacherBudgetAction = defineAction({
  name: '_admin.setTeacherBudget',
  auth: 'admin',
  input: teacherBudgetSchema,
  handler: async (input, ctx) => {
    await setTeacherBudget(ctx, input);
    refresh('/admin/ai');
    return { ok: true as const };
  },
});

export const testModelAction = defineAction({
  name: '_admin.testModel',
  auth: 'admin',
  input: testModelSchema,
  handler: async (input) => testModel(input),
});

export const refreshModelListAction = defineAction({
  name: '_admin.refreshModelList',
  auth: 'admin',
  input: z.object({}),
  handler: async () => {
    const catalog = await getModelCatalog({ force: true, live: true });
    refresh('/admin/ai');
    return { count: catalog.models.length, source: catalog.source, error: catalog.error };
  },
});

// ---------------------------------------------------------------- institutes

export const createInstituteAction = defineAction({
  name: '_admin.createInstitute',
  auth: 'admin',
  input: createInstituteSchema,
  handler: async (input, ctx) => {
    const out = await createInstitute(ctx, input);
    refresh('/admin/institutes');
    return out;
  },
});

export const setInstituteStatusAction = defineAction({
  name: '_admin.setInstituteStatus',
  auth: 'admin',
  input: setInstituteStatusSchema,
  handler: async (input, ctx) => {
    await setInstituteStatus(ctx, input);
    refresh('/admin/institutes', `/admin/institutes/${input.orgId}`);
    return { status: input.status };
  },
});

export const setInstitutePolicyAction = defineAction({
  name: '_admin.setInstitutePolicy',
  auth: 'admin',
  input: setInstitutePolicySchema,
  handler: async (input, ctx) => {
    await setInstitutePolicy(ctx, input);
    refresh(`/admin/institutes/${input.orgId}`);
    return { allowed: input.allowed };
  },
});

// ---------------------------------------------------------------- users

export const setUserSuspendedAction = defineAction({
  name: '_admin.setUserSuspended',
  auth: 'admin',
  input: setUserSuspendedSchema,
  handler: async (input, ctx) => {
    await setUserSuspended(ctx, input);
    refresh('/admin/users', `/admin/users/${input.userId}`);
    return { suspended: input.suspended };
  },
});

export const setUserAdminAction = defineAction({
  name: '_admin.setUserAdmin',
  auth: 'admin',
  input: setUserAdminSchema,
  handler: async (input, ctx) => {
    await setUserAdmin(ctx, input);
    refresh('/admin/users', `/admin/users/${input.userId}`);
    return { admin: input.admin };
  },
});

export const sendPasswordResetAction = defineAction({
  name: '_admin.sendPasswordReset',
  auth: 'admin',
  input: userIdSchema,
  handler: async (input, ctx) => sendPasswordReset(ctx, input),
});

// ---------------------------------------------------------------- jobs

export const retryJobAction = defineAction({
  name: '_admin.retryJob',
  auth: 'admin',
  input: jobIdSchema,
  handler: async (input, ctx) => {
    await retryJob(ctx, input);
    refresh('/admin/jobs');
    return { ok: true as const };
  },
});

export const cancelJobAction = defineAction({
  name: '_admin.cancelJob',
  auth: 'admin',
  input: jobIdSchema,
  handler: async (input, ctx) => {
    await cancelJob(ctx, input);
    refresh('/admin/jobs');
    return { ok: true as const };
  },
});
