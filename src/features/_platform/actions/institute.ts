'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { zId } from '@/lib/validation';
import { brandingSchema, instituteInviteSchema, instituteSettingsSchema, policySchema } from '../schemas';
import {
  removeInstituteMember,
  setInstitutePolicy,
  setMemberAdmin,
  updateBranding,
  updateInstituteSettings,
} from '../server/institutes';
import { acceptInvite, inviteToInstitute, revokeInstituteInvite } from '../server/invites';

/** All institute actions use `auth: 'institute-admin'`: the input's `orgId` must be an institute the caller runs. */

export const inviteMembersAction = defineAction({
  name: '_platform.inviteMembers',
  auth: 'institute-admin',
  input: instituteInviteSchema,
  handler: async ({ emails, role, message }, ctx) =>
    inviteToInstitute({ userId: ctx.userId, orgId: ctx.orgId, role: ctx.role }, emails, role, message),
});

export const revokeMemberInviteAction = defineAction({
  name: '_platform.revokeMemberInvite',
  auth: 'institute-admin',
  input: z.object({ orgId: zId('org'), inviteId: zId('inv') }),
  handler: async ({ inviteId }, ctx) => {
    await revokeInstituteInvite(ctx, inviteId);
    return { inviteId };
  },
});

export const setMemberAdminAction = defineAction({
  name: '_platform.setMemberAdmin',
  auth: 'institute-admin',
  input: z.object({ orgId: zId('org'), userId: zId('usr'), admin: z.boolean() }),
  handler: async ({ userId, admin }, ctx) => {
    await setMemberAdmin(ctx, userId, admin);
    return { userId, admin };
  },
});

export const removeMemberAction = defineAction({
  name: '_platform.removeMember',
  auth: 'institute-admin',
  input: z.object({ orgId: zId('org'), userId: zId('usr') }),
  handler: async ({ userId }, ctx) => {
    await removeInstituteMember(ctx, userId);
    return { userId };
  },
});

export const setPolicyAction = defineAction({
  name: '_platform.setPolicy',
  auth: 'institute-admin',
  input: policySchema,
  handler: async ({ feature, allowed }, ctx) => {
    await setInstitutePolicy(ctx, feature, allowed);
    return { feature, allowed };
  },
});

export const saveInstituteSettingsAction = defineAction({
  name: '_platform.saveInstituteSettings',
  auth: 'institute-admin',
  input: instituteSettingsSchema,
  handler: async ({ orgId: _orgId, ...input }, ctx) => {
    await updateInstituteSettings(ctx, input);
    return { ok: true };
  },
});

export const saveBrandingAction = defineAction({
  name: '_platform.saveBranding',
  auth: 'institute-admin',
  input: brandingSchema,
  handler: async ({ brandColor, logoFileId }, ctx) => {
    await updateBranding(ctx, { brandColor, logoFileId });
    return { ok: true };
  },
});

/** Accepts a batch or institute invite for the signed-in person. */
export const acceptInviteAction = defineAction({
  name: '_platform.acceptInvite',
  auth: 'user',
  input: z.object({ token: z.string().trim().min(8).max(64) }),
  handler: async ({ token }, ctx) => acceptInvite(ctx.viewer, token),
});
