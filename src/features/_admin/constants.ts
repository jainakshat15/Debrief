/**
 * Admin console constants (isomorphic).
 *
 * The usage dashboard reads `usage_events`. These are the event names it counts; features emit them with
 * `track(ctx, name, props, { orgId, teacherId, quantity })`. See docs/features/_admin.md#usage-event-contract.
 */
export const USAGE_EVENTS = {
  /** A class recording finished. quantity = recorded minutes. Attributed to the class teacher. */
  classRecorded: 'recording.completed',
  /** A student was present in a class (attendance). quantity = minutes in class. */
  attended: 'attendance.present',
  /** A student submitted a quiz attempt. */
  quizSubmitted: 'quizzes.attempt_submitted',
  /** A student submitted an assignment. */
  assignmentSubmitted: 'assignments.submitted',
  /** A student asked a question on a recording. */
  questionAsked: 'class_qa.question_asked',
} as const;

/** Mirrors AI_TASK_KINDS in src/lib/ai/tiers.ts (that module is server-only). */
export const AI_TASK_KINDS_LIST = ['chat', 'generate', 'long_context'] as const;
export type AdminAiTaskKind = (typeof AI_TASK_KINDS_LIST)[number];

export const AI_TASK_KIND_LABELS: Record<AdminAiTaskKind, { label: string; info: string }> = {
  chat: { label: 'Chat', info: 'Assistant conversations and short answers.' },
  generate: {
    label: 'Generate',
    info: 'Summaries, quizzes, notes and other content made from a class or topic.',
  },
  long_context: {
    label: 'Long context',
    info: 'Very long inputs such as full class transcripts or big PDFs. Pick a model with a large context window.',
  },
};

/** 1 USD in micro-USD (ai_usage stores cost in micro-USD). */
export const MICRO_USD = 1_000_000;

export const PAGE_SIZE = 25;
