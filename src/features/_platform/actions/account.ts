'use server';

import { eq } from 'drizzle-orm';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { users } from '@/db/schema';
import { defineAction, noInput } from '@/lib/actions';
import { getTeacherContext, setActiveWorkspace, teachingWorkspaces } from '@/lib/context';
import { getDb } from '@/lib/db';
import { conflict, forbidden, validation } from '@/lib/errors';
import { zId } from '@/lib/validation';
import {
  accountSchema,
  aiContextSchema,
  aiTierSchema,
  createInstituteSchema,
  featureSelectionSchema,
  joinCodeSchema,
  onboardingBatchSchema,
  profileSchema,
} from '../schemas';
import {
  advanceOnboarding,
  completeOnboarding,
  loadTeacherAccount,
  ONBOARDING_STEPS,
  saveAiTier,
  saveFeatureSelection,
  saveTeacherProfile,
} from '../server/account';
import { saveAiContext } from '../server/ai-context';
import { createTeacherBatch } from '../server/batches';
import { createInstituteFor, leaveInstitute } from '../server/institutes';
import { getOrCreateLinkInvite, importRosterCsv, inviteToBatch } from '../server/invites';
import { lookupInvite } from '../server/invites';
import { normaliseInviteInput } from '../server/tokens';

/** Sets the active teaching workspace (validated against memberships). */
export const switchWorkspaceAction = defineAction({
  name: '_platform.switchWorkspace',
  auth: 'user',
  input: zId('org'),
  handler: async (orgId) => {
    await setActiveWorkspace(orgId);
    refresh();
    return { orgId };
  },
});

/** Settings → AI context: the teacher's layer (+ workspace notes for owners/admins). */
export const saveAiContextAction = defineAction({
  name: '_platform.saveAiContext',
  auth: 'teacher',
  input: aiContextSchema,
  handler: async (input, ctx) => {
    await saveAiContext(ctx, input);
    return { saved: true };
  },
});

// ---------------------------------------------------------------- teacher profile + onboarding

const onboardingProfileSchema = profileSchema.extend({ onboarding: z.boolean().optional() });

/** Onboarding step 1 / Settings → Profile. Makes the user a teacher (personal workspace) on first save. */
export const saveProfileAction = defineAction({
  name: '_platform.saveProfile',
  auth: 'user',
  input: onboardingProfileSchema,
  handler: async ({ onboarding, ...input }, ctx) => {
    const result = await saveTeacherProfile(ctx.userId, input, onboarding ? { onboardingStep: 1 } : {});
    return result;
  },
});

/** Onboarding step 2 / Settings → Features. Validates against platform + institute and saves. */
export const saveFeaturesAction = defineAction({
  name: '_platform.saveFeatures',
  auth: 'user',
  input: featureSelectionSchema.extend({ onboarding: z.boolean().optional() }),
  handler: async (input, ctx, meta) => {
    const workspaces = teachingWorkspaces(ctx.viewer);
    if (!workspaces.length) throw forbidden('Finish your profile first.');
    const tctx = await getTeacherContext();
    const result = await saveFeatureSelection(
      { userId: ctx.userId, orgId: tctx.orgId, requestId: meta.requestId },
      input.features,
    );
    if (input.onboarding) await advanceOnboarding(ctx.userId, 2);
    return result;
  },
});

export const saveAiTierAction = defineAction({
  name: '_platform.saveAiTier',
  auth: 'user',
  input: aiTierSchema.extend({ onboarding: z.boolean().optional() }),
  handler: async (input, ctx) => {
    const tier = await saveAiTier(ctx.userId, input.tier);
    if (input.onboarding) await advanceOnboarding(ctx.userId, 3);
    return { tier: tier.key, label: tier.label };
  },
});

/** Onboarding step 4: first batch, with invites by email and/or a CSV roster. Returns the share link. */
export const onboardingBatchAction = defineAction({
  name: '_platform.onboardingBatch',
  auth: 'teacher',
  input: onboardingBatchSchema,
  handler: async (input, ctx) => {
    const { batchId } = await createTeacherBatch(ctx, {
      name: input.name,
      kind: 'cohort',
      color: 'accent',
      description: undefined,
    });
    const emailReport = input.emails.length
      ? await inviteToBatch(
          ctx,
          batchId,
          input.emails.map((email) => ({ email, name: email.split('@')[0] ?? email })),
        )
      : null;
    const csvReport = input.csv?.trim()
      ? await importRosterCsv(ctx, batchId, input.csv, { sendEmails: true })
      : null;
    const link = await getOrCreateLinkInvite(ctx, batchId);
    await advanceOnboarding(ctx.userId, 4, { batchCreated: batchId });
    return {
      batchId,
      link: { url: link.url, code: link.code, expiresAt: link.expiresAt.toISOString() },
      invited: (emailReport?.invited.length ?? 0) + (csvReport?.invited.length ?? 0),
      errors: csvReport?.errors ?? [],
      duplicates: csvReport?.duplicates ?? [],
    };
  },
});

/** Marks a step as done without saving anything (optional steps: "Skip for now"). */
export const skipOnboardingStepAction = defineAction({
  name: '_platform.skipOnboardingStep',
  auth: 'user',
  input: z.object({
    step: z
      .number()
      .int()
      .min(0)
      .max(ONBOARDING_STEPS.length - 1),
  }),
  handler: async ({ step }, ctx) => {
    const account = await loadTeacherAccount(ctx.userId);
    if (!account.isTeacher) throw conflict('Finish your profile first.');
    await advanceOnboarding(ctx.userId, step + 1 > ONBOARDING_STEPS.length - 1 ? step : step + 1);
    return { ok: true };
  },
});

export const completeOnboardingAction = defineAction({
  name: '_platform.completeOnboarding',
  auth: 'user',
  input: noInput,
  handler: async (_input, ctx) => {
    const account = await loadTeacherAccount(ctx.userId);
    if (!account.isTeacher) throw conflict('Finish your profile first.');
    await completeOnboarding(ctx.userId);
    return { redirectTo: '/teach' };
  },
});

// ---------------------------------------------------------------- workspaces

export const createInstituteAction = defineAction({
  name: '_platform.createInstitute',
  auth: 'user',
  input: createInstituteSchema,
  handler: async (input, ctx) => {
    const created = await createInstituteFor(ctx.viewer, input);
    if (input.alsoTeach) await setActiveWorkspace(created.orgId).catch(() => undefined);
    return created;
  },
});

export const leaveInstituteAction = defineAction({
  name: '_platform.leaveInstitute',
  auth: 'user',
  input: z.object({ orgId: zId('org') }),
  handler: async ({ orgId }, ctx) => {
    await leaveInstitute(ctx.viewer, orgId);
    return { ok: true };
  },
});

// ---------------------------------------------------------------- student account

export const saveAccountAction = defineAction({
  name: '_platform.saveAccount',
  auth: 'user',
  input: accountSchema,
  handler: async (input, ctx) => {
    await getDb()
      .update(users)
      .set({ name: input.name, timeZone: input.timeZone })
      .where(eq(users.id, ctx.userId));
    return { ok: true };
  },
});

/** "Join with a code or link": resolves what the student typed to an invite page. */
export const resolveJoinCodeAction = defineAction({
  name: '_platform.resolveJoinCode',
  auth: 'public',
  input: joinCodeSchema,
  handler: async ({ code }) => {
    const token = normaliseInviteInput(code);
    if (!token) throw validation({ code: ["That doesn't look like a Debrief code or invite link"] });
    const details = await lookupInvite(token);
    if (details.status === 'not_found')
      throw validation({ code: ["We couldn't find that code. Check it and try again."] });
    return { href: `/invite/${token}` };
  },
});
