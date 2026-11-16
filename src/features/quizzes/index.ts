import 'server-only';

/**
 * Public API of quizzes (server). Other features may import only from here and must check `isEnabled(ctx, 'quizzes')`
 * first (the functions below also return empty results when it is off).
 *
 * For agent W ("Work to grade" and the student profile):
 *   - listUngradedQuizAnswers(ctx, { limit? }) → long answers waiting for marks (each with an `href` to grade it)
 *   - countUngradedQuizAnswers(ctx) → number
 *   - getStudentScoreByDifficulty(ctx, studentId) → ScoresByDifficulty | null (null when quizzes or difficulty is off)
 *   - <StudentScoreByDifficulty ctx={ctx} studentId={id} /> → server component card (renders nothing when off / no data)
 *
 * For the student home ("Due next" in student_portal):
 *   - listStudentQuizzes(ctx) → StudentQuizRow[] (only teachers with `quizzes` on; each row carries teacherId/orgId
 *     so the caller can further scope per teacher, e.g. to teachers with the student portal on)
 */
export { manifest } from './manifest';
export {
  countUngradedQuizAnswers,
  gradeQuizAnswer,
  listUngradedQuizAnswers,
  type UngradedQuizAnswer,
} from './server/grading';
export { getStudentScoreByDifficulty, listTeacherQuizzes, type TeacherQuizRow } from './server/results';
export { listStudentQuizzes, quizItemsWithVisibleResults, type StudentQuizRow } from './server/attempts';
export { StudentScoreByDifficulty } from './components/student-score-by-difficulty';
export { createQuizShell, loadQuiz, questionOf, setQuizQuestions } from './server/builder';
export { QUESTION_KIND_LABELS, type QuestionData } from './schemas';
