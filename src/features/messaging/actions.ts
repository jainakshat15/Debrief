'use server';

import { z } from 'zod';
import { MESSAGE_REF_TYPES } from '@/db/schema';
import { defineAction } from '@/lib/actions';
import { getStudentContext, getTeacherContext } from '@/lib/context';
import { zId } from '@/lib/validation';
import {
  addGroupMembers,
  deleteMessage,
  markConversationRead,
  messageTeacher,
  openBatchChat,
  openClassChat,
  removeGroupMember,
  renameConversation,
  sendMessage,
  setAnnouncementOnly,
  setMemberFlags,
  startChatWithStudents,
} from './server/conversations';
import { MAX_ATTACHMENTS, MESSAGE_MAX_LENGTH } from './server/rules';

/**
 * Messaging actions. The same messenger runs in /teach and /learn, so shared actions take `as` (which side the
 * person is using) and resolve that context; the wrapper checks the platform switch and the services re-check the
 * feature for the conversation's owning teacher (student side + portal for students).
 */
const zAs = z.enum(['teacher', 'student']);
const contextFor = (as: z.infer<typeof zAs>) => (as === 'teacher' ? getTeacherContext() : getStudentContext());

export const sendMessageAction = defineAction({
  name: 'messaging.send',
  auth: 'user',
  feature: 'messaging',
  input: z.object({
    as: zAs,
    conversationId: zId('cnv'),
    body: z.string().max(MESSAGE_MAX_LENGTH, `Keep messages under ${MESSAGE_MAX_LENGTH} characters.`),
    fileIds: z.array(zId('fil')).max(MAX_ATTACHMENTS).optional(),
    moment: z.object({ classId: zId('cls'), atSeconds: z.number().min(0).max(86_400) }).optional(),
    ref: z.object({ type: z.enum(MESSAGE_REF_TYPES), id: z.string().min(3).max(64) }).optional(),
  }),
  handler: async ({ as, ...input }) => sendMessage(await contextFor(as), input),
});

export const deleteMessageAction = defineAction({
  name: 'messaging.delete',
  auth: 'user',
  feature: 'messaging',
  input: z.object({ as: zAs, messageId: zId('msg') }),
  handler: async ({ as, messageId }) => {
    await deleteMessage(await contextFor(as), messageId);
    return { deleted: true };
  },
});

export const markReadAction = defineAction({
  name: 'messaging.markRead',
  auth: 'user',
  feature: 'messaging',
  input: z.object({ as: zAs, conversationId: zId('cnv') }),
  handler: async ({ as, conversationId }) => {
    await markConversationRead(await contextFor(as), conversationId);
    return { read: true };
  },
});

export const setChatFlagsAction = defineAction({
  name: 'messaging.setFlags',
  auth: 'user',
  feature: 'messaging',
  input: z.object({
    as: zAs,
    conversationId: zId('cnv'),
    muted: z.boolean().optional(),
    archived: z.boolean().optional(),
  }),
  handler: async ({ as, conversationId, muted, archived }) => {
    await setMemberFlags(await contextFor(as), conversationId, { muted, archived });
    return { muted, archived };
  },
});

export const messageTeacherAction = defineAction({
  name: 'messaging.messageTeacher',
  auth: 'student',
  feature: 'messaging',
  input: z.object({ teacherId: zId('usr'), orgId: zId('org') }),
  handler: async (input, ctx) => messageTeacher(ctx, input),
});

export const startChatAction = defineAction({
  name: 'messaging.startChat',
  auth: 'teacher',
  feature: 'messaging',
  input: z.discriminatedUnion('mode', [
    z.object({
      mode: z.literal('students'),
      studentIds: z.array(zId('stu')).min(1, 'Pick at least one student').max(200),
      name: z.string().trim().max(60).optional(),
    }),
    z.object({ mode: z.literal('batch'), batchId: zId('bat') }),
    z.object({ mode: z.literal('class'), classId: zId('cls') }),
  ]),
  handler: async (input, ctx) => {
    if (input.mode === 'students') return startChatWithStudents(ctx, input);
    if (input.mode === 'batch') return { ...(await openBatchChat(ctx, input.batchId)), kind: 'batch' as const };
    return { ...(await openClassChat(ctx, input.classId)), kind: 'class' as const };
  },
});

export const renameChatAction = defineAction({
  name: 'messaging.rename',
  auth: 'teacher',
  feature: 'messaging',
  input: z.object({ conversationId: zId('cnv'), name: z.string().trim().max(60, 'Keep the name under 60 characters') }),
  handler: async ({ conversationId, name }, ctx) => {
    await renameConversation(ctx, conversationId, name);
    return { name: name || null };
  },
});

export const setAnnouncementOnlyAction = defineAction({
  name: 'messaging.announcementOnly',
  auth: 'teacher',
  feature: 'messaging',
  input: z.object({ conversationId: zId('cnv'), on: z.boolean() }),
  handler: async ({ conversationId, on }, ctx) => {
    await setAnnouncementOnly(ctx, conversationId, on);
    return { on };
  },
});

export const addMembersAction = defineAction({
  name: 'messaging.addMembers',
  auth: 'teacher',
  feature: 'messaging',
  input: z.object({ conversationId: zId('cnv'), studentIds: z.array(zId('stu')).min(1, 'Pick at least one student') }),
  handler: async ({ conversationId, studentIds }, ctx) => ({
    added: await addGroupMembers(ctx, conversationId, studentIds),
  }),
});

export const removeMemberAction = defineAction({
  name: 'messaging.removeMember',
  auth: 'teacher',
  feature: 'messaging',
  input: z.object({ conversationId: zId('cnv'), userId: zId('usr') }),
  handler: async ({ conversationId, userId }, ctx) => {
    await removeGroupMember(ctx, conversationId, userId);
    return { removed: true };
  },
});
