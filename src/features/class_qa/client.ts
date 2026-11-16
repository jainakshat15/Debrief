/**
 * Client entry of class_qa for other features' client components (allowed by the import rules):
 * - summaries: `AskComposer`, `useTranscriptComments` (per-line comment threads in the transcript pane);
 * - messaging: `ClassChatCardView` (questions and comment threads as cards inside class chats).
 * Render them only when class_qa is on for the class's teacher; the data comes from `@/features/class_qa`.
 */
export { AskComposer } from './components/ask-composer';
export { ClassChatCardView, type ClassChatCard } from './components/class-chat-card';
export { CommentThread, useTranscriptComments, type CommentThreads, type CommentView } from './components/transcript-comments';
