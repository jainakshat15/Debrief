import 'server-only';

/**
 * Public API of class_qa (server-side). Other features may import only from here and must list `class_qa` in
 * manifest.dependsOn or check isEnabled() first. Client components: `@/features/class_qa/client`.
 */
export { manifest } from './manifest';
export {
  answerQuestion,
  askQuestion,
  openQuestionCount,
  questionInbox,
  type QuestionView,
} from './server/service';
export {
  classChatCards,
  threadsForStudentClass,
  threadsForTeacherClass,
  type ChatCommentsCard,
  type ChatQuestionCard,
  type ClassChatCard,
  type CommentThreads,
  type CommentView,
} from './server/comments';
