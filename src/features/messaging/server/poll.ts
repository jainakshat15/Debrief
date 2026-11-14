import 'server-only';
import { getDb, type Db } from '@/lib/db';
import type { MessagingContext } from './access';
import {
  getConversation,
  listConversations,
  listMessages,
  markConversationRead,
  type ConversationDetail,
  type ConversationSummary,
  type MessageView,
} from './conversations';

export interface PollResult {
  conversations: ConversationSummary[];
  /** Total unread (muted and archived chats excluded) — the nav badge. */
  unread: number;
  /** New messages in the open conversation after `after` (or the latest page when `after` is missing). */
  messages: MessageView[];
  /** Fresh details of the open conversation (read receipts, posting rights). */
  conversation: ConversationDetail | null;
  /** Server time; the client sends it back as `after` next time. */
  now: string;
}

/**
 * One round trip for the messenger: chat list with unread counts, new messages in the open chat and its read
 * receipts. Marks the open chat read when the client says it is visible.
 */
export async function pollMessenger(
  ctx: MessagingContext,
  input: { conversationId?: string; after?: Date; markRead: boolean },
  db: Db = getDb(),
): Promise<PollResult> {
  const now = new Date();
  let messages: MessageView[] = [];
  let conversation: ConversationDetail | null = null;
  if (input.conversationId) {
    if (input.markRead) await markConversationRead(ctx, input.conversationId, db);
    messages = await listMessages(ctx, input.conversationId, { after: input.after }, db);
    conversation = await getConversation(ctx, input.conversationId, db);
  }
  const conversations = await listConversations(ctx, {}, db);
  const unread = conversations.filter((c) => !c.muted && !c.archived).reduce((n, c) => n + c.unread, 0);
  return { conversations, unread, messages, conversation, now: now.toISOString() };
}
