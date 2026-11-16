/**
 * Public API of difficulty (isomorphic: safe in client and server components).
 *
 * - `DifficultyField` (client): labelled Easy · Medium · Hard picker; pass `enabled={isEnabled(ctx, 'difficulty')}`.
 * - `ScoreByDifficulty` (server-safe): rows of right/total per level; renders nothing when off or empty.
 * - Pure helpers: mix, overall level, balance, score accumulation.
 * Per-student data comes from `@/features/quizzes` (`getStudentScoreByDifficulty`, `<StudentScoreByDifficulty>`).
 */
export * from './lib';
