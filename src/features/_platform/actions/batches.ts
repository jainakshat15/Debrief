'use server';

import { z } from 'zod';
import { defineAction } from '@/lib/actions';
import { zId } from '@/lib/validation';
import { batchSchema, emailInviteSchema, INVITE_EXPIRY_DAYS } from '../schemas';
import {
  createTeacherBatch,
  removeFromBatch,
  setBatchArchived,
  updateBatch,
} from '../server/batches';
import {
  getOrCreateLinkInvite,
  importRosterCsv,
  inviteToBatch,
  regenerateLinkInvite,
  resendBatchInvite,
  revokeBatchInvite,
} from '../server/invites';
import { nameFromEmail } from '../csv';

const batchId = z.object({ batchId: zId('bat') });

export const createBatchAction = defineAction({
  name: '_platform.createBatch',
  auth: 'teacher',
  input: batchSchema,
  handler: async (input, ctx, meta) => createTeacherBatch({ ...ctx, requestId: meta.requestId }, input),
});

export const updateBatchAction = defineAction({
  name: '_platform.updateBatch',
  auth: 'teacher',
  input: batchSchema.extend({ batchId: zId('bat') }),
  handler: async ({ batchId: id, ...input }, ctx) => {
    await updateBatch(ctx, id, input);
    return { batchId: id };
  },
});

export const archiveBatchAction = defineAction({
  name: '_platform.archiveBatch',
  auth: 'teacher',
  input: batchId.extend({ archived: z.boolean() }),
  handler: async ({ batchId: id, archived }, ctx) => {
    await setBatchArchived(ctx, id, archived);
    return { batchId: id, archived };
  },
});

export const removeStudentAction = defineAction({
  name: '_platform.removeStudent',
  auth: 'teacher',
  input: batchId.extend({ studentId: zId('stu') }),
  handler: async ({ batchId: id, studentId }, ctx) => {
    await removeFromBatch(ctx, id, studentId);
    return { studentId };
  },
});

function serialiseLink(link: Awaited<ReturnType<typeof getOrCreateLinkInvite>>) {
  return { url: link.url, code: link.code, expiresAt: link.expiresAt.toISOString(), useCount: link.useCount };
}

export const regenerateLinkAction = defineAction({
  name: '_platform.regenerateLink',
  auth: 'teacher',
  input: batchId.extend({
    expiryDays: z.coerce
      .number()
      .int()
      .refine((n) => (INVITE_EXPIRY_DAYS as readonly number[]).includes(n), 'Pick one of the options'),
  }),
  handler: async ({ batchId: id, expiryDays }, ctx) => serialiseLink(await regenerateLinkInvite(ctx, id, expiryDays)),
});

export const emailInvitesAction = defineAction({
  name: '_platform.emailInvites',
  auth: 'teacher',
  input: emailInviteSchema,
  handler: async ({ batchId: id, emails, message }, ctx) =>
    inviteToBatch(
      ctx,
      id,
      emails.map((email) => ({ email, name: nameFromEmail(email) })),
      { message },
    ),
});

export const importCsvAction = defineAction({
  name: '_platform.importCsv',
  auth: 'teacher',
  input: batchId.extend({
    csv: z.string().min(1, 'Choose a CSV file or paste the list').max(500_000, 'The file is too large'),
    sendEmails: z.boolean().default(true),
  }),
  handler: async ({ batchId: id, csv, sendEmails }, ctx) => importRosterCsv(ctx, id, csv, { sendEmails }),
});

export const revokeInviteAction = defineAction({
  name: '_platform.revokeInvite',
  auth: 'teacher',
  input: z.object({ inviteId: zId('inv') }),
  handler: async ({ inviteId }, ctx) => {
    await revokeBatchInvite(ctx, inviteId);
    return { inviteId };
  },
});

export const resendInviteAction = defineAction({
  name: '_platform.resendInvite',
  auth: 'teacher',
  input: z.object({ inviteId: zId('inv') }),
  handler: async ({ inviteId }, ctx) => {
    await resendBatchInvite(ctx, inviteId);
    return { inviteId };
  },
});
