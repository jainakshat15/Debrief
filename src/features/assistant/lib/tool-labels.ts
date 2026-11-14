/**
 * Plain-words labels for tools: confirm-card headings for action tools and "Checking …" lines for read tools.
 * Unknown tools fall back to a label made from their name, so new feature tools work without changes here. Pure.
 */
const ACTION_TITLES: Record<string, string> = {
  scheduling_schedule_class: 'Schedule a class',
  scheduling_reschedule_class: 'Move a class',
  scheduling_cancel_class: 'Cancel a class',
  planner_create_plan: 'Draft a plan',
  planner_schedule_plan: 'Schedule a plan',
  syllabus_add_topics: 'Add topics to the syllabus',
  assignments_create: 'Create an assignment',
  assignments_share: 'Share an assignment',
  assignments_remind_missing: 'Remind students',
  assignments_extend_deadline: 'Extend a deadline',
  assignments_grade: 'Grade work',
  content_share_with_batch: 'Share content',
  ai_content_make_quiz: 'Make a quiz',
  ai_content_generate_for_class: 'Make class material',
  quizzes_close: 'Close a quiz',
  student_insights_add_note: 'Add a private note',
  messaging_post_to_batch: 'Post in a batch chat',
};

const READ_LABELS: Record<string, string> = {
  scheduling_list_classes: 'Checking your calendar',
  scheduling_find_class: 'Finding the class',
  scheduling_get_class: 'Opening the class',
  syllabus_of_batch: 'Reading the syllabus',
  syllabus_coverage: 'Checking syllabus coverage',
  assignments_work_to_grade: 'Checking work to grade',
  assignments_status: 'Checking assignments',
  student_insights_falling_behind: 'Checking who is falling behind',
  student_insights_student_summary: 'Looking at the student',
  quizzes_results: 'Checking quiz results',
  quizzes_weak_questions: 'Finding hard questions',
  content_find: 'Searching your library',
  messaging_list_chats: 'Checking your chats',
};

function words(name: string): string {
  const text = name.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function actionTitle(tool: string): string {
  return ACTION_TITLES[tool] ?? words(tool);
}

export function readLabel(tool: string): string {
  return READ_LABELS[tool] ?? `Using ${words(tool).toLowerCase()}`;
}
