import type { FeatureKey } from '@/lib/features/keys';

/**
 * Notification types (isomorphic: used by the preferences UI and the server).
 *
 * A type is "<feature>.<event>". Features emit types with `notifyUsers()` / `deliverToStudents()`; unknown types
 * still work (they fall back to their feature's category and an "Open" action). Add a row here so the type gets a
 * label, a one-click action and a line in the preferences screen.
 */
export const NOTIFICATION_CATEGORIES = ['class', 'grading', 'students', 'messages', 'content', 'other'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type NotificationTone = 'accent' | 'blue' | 'violet' | 'amber' | 'red' | 'neutral';

export interface NotificationTypeInfo {
  type: string;
  feature: FeatureKey;
  /** Preferences label ("A student submits work"). */
  label: string;
  /** Who receives it. */
  audience: 'teacher' | 'student' | 'both';
  category: NotificationCategory;
  /** Primary one-click action ("Grade now", "Review class", "Reply"). */
  actionLabel: string;
  /** Lucide icon name for the row. */
  icon: string;
  tone: NotificationTone;
  /** Email a copy straight away by default (otherwise it waits for the daily digest). */
  defaultEmail: boolean;
  /** A second one-click action next to the primary one ("Open calendar"), per audience. */
  secondary?: { label: string; teacherHref: string; studentHref: string };
}

export const NOTIFICATION_TYPES: readonly NotificationTypeInfo[] = [
  {
    type: 'messaging.new_message',
    feature: 'messaging',
    label: 'New messages',
    audience: 'both',
    category: 'messages',
    actionLabel: 'Reply',
    icon: 'MessageSquare',
    tone: 'blue',
    defaultEmail: false,
  },
  {
    type: 'summaries.ready_for_review',
    feature: 'summaries',
    label: 'A class is ready for you to review',
    audience: 'teacher',
    category: 'class',
    actionLabel: 'Review class',
    icon: 'Sparkles',
    tone: 'accent',
    defaultEmail: true,
  },
  {
    type: 'summaries.shared',
    feature: 'summaries',
    label: 'A class summary is shared with you',
    audience: 'student',
    category: 'class',
    actionLabel: 'Read summary',
    icon: 'FileText',
    tone: 'accent',
    defaultEmail: true,
  },
  {
    type: 'scheduling.class_scheduled',
    feature: 'scheduling',
    label: 'A class is scheduled',
    audience: 'student',
    category: 'class',
    actionLabel: 'Open class',
    icon: 'CalendarDays',
    tone: 'blue',
    defaultEmail: true,
  },
  {
    // Emitted by scheduling's reminder job (`scheduling.reminder_<kind>`), 15 minutes and a day before a class.
    type: 'scheduling.reminder_15m',
    feature: 'scheduling',
    label: 'A class starts soon',
    audience: 'both',
    category: 'class',
    actionLabel: 'Start class',
    icon: 'Clock',
    tone: 'blue',
    defaultEmail: false,
    secondary: { label: 'Open calendar', teacherHref: '/teach/calendar', studentHref: '/learn/calendar' },
  },
  {
    type: 'scheduling.reminder_24h',
    feature: 'scheduling',
    label: 'A class is tomorrow',
    audience: 'both',
    category: 'class',
    actionLabel: 'Open class',
    icon: 'CalendarDays',
    tone: 'blue',
    defaultEmail: false,
  },
  {
    type: 'recording.failed',
    feature: 'recording',
    label: 'A recording failed',
    audience: 'teacher',
    category: 'class',
    actionLabel: 'Open class',
    icon: 'VideoOff',
    tone: 'red',
    defaultEmail: true,
  },
  {
    type: 'attendance.low',
    feature: 'attendance',
    label: 'Attendance was low in a class',
    audience: 'teacher',
    category: 'students',
    actionLabel: 'View attendance',
    icon: 'Users',
    tone: 'amber',
    defaultEmail: false,
  },
  {
    type: 'assignments.submitted',
    feature: 'assignments',
    label: 'A student submits work',
    audience: 'teacher',
    category: 'grading',
    actionLabel: 'Grade now',
    icon: 'FileCheck',
    tone: 'amber',
    defaultEmail: false,
  },
  {
    type: 'assignments.published',
    feature: 'assignments',
    label: 'New work is assigned to you',
    audience: 'student',
    category: 'grading',
    actionLabel: 'Open assignment',
    icon: 'ClipboardList',
    tone: 'violet',
    defaultEmail: true,
  },
  {
    type: 'assignments.graded',
    feature: 'assignments',
    label: 'Your work is graded',
    audience: 'student',
    category: 'grading',
    actionLabel: 'See marks',
    icon: 'Award',
    tone: 'accent',
    defaultEmail: true,
  },
  {
    type: 'assignments.missed',
    feature: 'assignments',
    label: 'Students miss a deadline',
    audience: 'teacher',
    category: 'students',
    actionLabel: 'See who',
    icon: 'Target',
    tone: 'red',
    defaultEmail: false,
  },
  {
    type: 'quizzes.results_in',
    feature: 'quizzes',
    label: 'Quiz results are in',
    audience: 'teacher',
    category: 'grading',
    actionLabel: 'See results',
    icon: 'Award',
    tone: 'accent',
    defaultEmail: false,
  },
  {
    type: 'quizzes.shared',
    feature: 'quizzes',
    label: 'A quiz is shared with you',
    audience: 'student',
    category: 'grading',
    actionLabel: 'Take quiz',
    icon: 'ListChecks',
    tone: 'violet',
    defaultEmail: true,
  },
  {
    type: 'content_library.shared',
    feature: 'content_library',
    label: 'New study material is shared with you',
    audience: 'student',
    category: 'content',
    actionLabel: 'Open',
    icon: 'BookOpen',
    tone: 'accent',
    defaultEmail: true,
  },
  {
    type: 'class_qa.question_asked',
    feature: 'class_qa',
    label: 'A student asks a question about a class',
    audience: 'teacher',
    category: 'messages',
    actionLabel: 'Reply',
    icon: 'MessageCircleQuestion',
    tone: 'blue',
    defaultEmail: false,
  },
  {
    type: 'class_qa.answered',
    feature: 'class_qa',
    label: 'Your question is answered',
    audience: 'student',
    category: 'messages',
    actionLabel: 'See answer',
    icon: 'MessageCircleQuestion',
    tone: 'blue',
    defaultEmail: true,
  },
  {
    type: 'student_insights.falling_behind',
    feature: 'student_insights',
    label: 'A student is falling behind',
    audience: 'teacher',
    category: 'students',
    actionLabel: 'View student',
    icon: 'TrendingDown',
    tone: 'amber',
    defaultEmail: false,
  },
];

const BY_TYPE = new Map(NOTIFICATION_TYPES.map((t) => [t.type, t]));

/** Category a feature's notifications fall under when the type isn't registered. */
const FEATURE_CATEGORY: Partial<Record<FeatureKey, NotificationCategory>> = {
  scheduling: 'class',
  recording: 'class',
  summaries: 'class',
  attendance: 'students',
  class_qa: 'messages',
  messaging: 'messages',
  assignments: 'grading',
  quizzes: 'grading',
  content_library: 'content',
  ai_content: 'content',
  student_insights: 'students',
};

export function notificationTypeInfo(type: string): NotificationTypeInfo | null {
  return BY_TYPE.get(type) ?? null;
}

export function categoryOf(type: string, feature: string): NotificationCategory {
  return (
    BY_TYPE.get(type)?.category ??
    (FEATURE_CATEGORY as Record<string, NotificationCategory | undefined>)[feature] ??
    'other'
  );
}

export function actionLabelOf(type: string): string {
  return BY_TYPE.get(type)?.actionLabel ?? 'Open';
}

/** Types a person sees in their preferences (teachers: teacher + both; students: student + both). */
export function typesFor(audience: 'teacher' | 'student'): NotificationTypeInfo[] {
  return NOTIFICATION_TYPES.filter((t) => t.audience === audience || t.audience === 'both');
}

/** Tab labels on the notifications page. */
export const CATEGORY_LABELS: Record<'teacher' | 'student', Partial<Record<NotificationCategory, string>>> = {
  teacher: { class: 'Classes', grading: 'Grading', students: 'Students', messages: 'Messages' },
  student: { class: 'Classes', grading: 'Work', content: 'Study material', messages: 'Messages' },
};
