/**
 * Public API of the messaging feature (types and server functions). Other features can open a chat for the
 * current viewer and link to it (`/teach/messages?c=<id>` or `/learn/messages?c=<id>`).
 */
export { manifest } from './manifest';
export {
  listConversations,
  messageTeacher,
  openBatchChat,
  openClassChat,
  sendMessage,
  startChatWithStudents,
  totalUnread,
  waitingForReply,
  type ConversationDetail,
  type ConversationSummary,
  type MessageView,
} from './server/conversations';
export { canPost, canStartDirect, directKeyFor } from './server/rules';
