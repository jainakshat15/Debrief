import type { ConversationKind } from '@/db/schema';

/**
 * Pure membership and posting rules for conversations (no I/O, unit-tested).
 *
 * Kinds:
 * - `direct`: one teacher and one student (or two teachers). Students may only open a direct chat with a teacher who
 *   teaches them; never with another student.
 * - `group`: a teacher and several students the teacher picked. Only teachers add or remove people.
 * - `batch`: everyone in a batch (its teachers and enrolled students, including students who join later).
 *   The teacher can make it announcement-only (students read, only teachers post).
 * - `class`: everyone on a class list (the host teacher and the students of the class's batches).
 */
export type ParticipantRole = 'teacher' | 'student';

/** Unique key of a direct chat in a workspace: the two user ids sorted and joined with ":". */
export function directKeyFor(a: string, b: string): string {
  return [a, b].sort().join(':');
}

/** Whether `role` can start a direct chat with `otherRole`. Students only message teachers. */
export function canStartDirect(role: ParticipantRole, otherRole: ParticipantRole): boolean {
  if (role === 'student') return otherRole === 'teacher';
  return true;
}

/** Whether `role` may post in a conversation of `kind`. */
export function canPost(input: {
  role: ParticipantRole;
  kind: ConversationKind;
  announcementOnly: boolean;
}): boolean {
  if (input.kind === 'batch' && input.announcementOnly) return input.role === 'teacher';
  return true;
}

/** Who may delete a message: its author, or a teacher in a batch / class / group chat (moderation). */
export function canDeleteMessage(input: {
  viewerId: string;
  viewerRole: ParticipantRole;
  authorId: string | null;
  kind: ConversationKind;
}): boolean {
  if (input.authorId && input.authorId === input.viewerId) return true;
  return input.viewerRole === 'teacher' && input.kind !== 'direct';
}

/** Rate limit for sending: at most `max` messages per author per window. */
export const SEND_RATE_LIMIT = { max: 20, windowSec: 60 } as const;

export function isRateLimited(sentInWindow: number, limit: { max: number } = SEND_RATE_LIMIT): boolean {
  return sentInWindow >= limit.max;
}

/** Messages after this instant count as unread for a member. */
export function unreadSince(member: { lastReadAt: Date | null; joinedAt: Date }): Date {
  return member.lastReadAt ?? member.joinedAt;
}

/** Number of unread messages for a member: newer than their read mark, not deleted, not their own. */
export function countUnread(
  messages: readonly { authorId: string | null; createdAt: Date; deletedAt: Date | null }[],
  member: { userId: string; lastReadAt: Date | null; joinedAt: Date },
): number {
  const since = unreadSince(member).getTime();
  return messages.filter(
    (m) => !m.deletedAt && m.authorId !== member.userId && m.createdAt.getTime() > since,
  ).length;
}

/** Teacher-dashboard rule: a chat is "waiting for your reply" when its newest message is from a student. */
export function isWaitingForReply(last: { authorRole: ParticipantRole | null } | null): boolean {
  return last?.authorRole === 'student';
}

export const MESSAGE_MAX_LENGTH = 4000;
export const MAX_ATTACHMENTS = 5;
