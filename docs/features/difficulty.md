# Difficulty levels (`difficulty`)

Depends on `content_library`. Easy · Medium · Hard on quiz questions, content items (notes, flashcards, practice
sets, cheat sheets, case studies) and assignments; "Mixed" is a generation choice only.

## Behaviour

- Questions carry their own level; a quiz never stores one — it shows its **mix** ("4 easy · 4 medium · 2 hard") and
  an **overall level** from the average rank (< 1.6 easy, > 2.4 hard). The quiz item's `difficulty` column is kept in
  sync on save so the library can filter by it.
- **Balance difficulty** (quiz builder, ≥ 3 questions, not already balanced) re-levels to about 30 % easy, 40 %
  medium, 30 % hard, keeping the teacher's relative order (`balanceLevels`).
- AI generation takes a level or "Mixed" (spread easy → hard); refine "easier/harder" shifts levels one step.
- Students see the level on lists, the quiz intro, each question while taking and reviewing, and **Your score by
  difficulty** on results. Teachers see score by difficulty on quiz results and on the student profile.
- **Off**: no badges, pickers, filters, mixes or scores anywhere (teacher and student); stored values are kept and come
  back when it is turned on again.

## Public API (`@/features/difficulty`, isomorphic)

- `DifficultyField` (client) — `{ enabled, value, onValueChange, allowMixed?, label?, hint?, info?, error?, size? }`.
  Agent W: use it in the assignment form with `enabled={isEnabled(ctx, 'difficulty')}`.
- `ScoreByDifficulty` (server-safe) — `{ scores, enabled }`; `DifficultyBadgeIf` — `{ enabled, level, compact? }`.
- Helpers: `mixOf`, `mixText`, `overallLevel`, `spread`, `assignLevels`, `balanceLevels`, `isBalanced`, `shiftLevel`,
  `addToScores`, `mergeScores`, `hasScores`.
- Per-student data: `getStudentScoreByDifficulty` / `<StudentScoreByDifficulty>` from `@/features/quizzes`.

## Gating

Every view takes an explicit `enabled` / `showDifficulty` flag computed on the server from the teacher's effective
features (students: the owning teacher's student side). Server responses null out levels when off (see
`difficulty.integration.test.ts`).

## Tests

`lib.test.ts` (mix, overall, spread, balance, shift, score accumulation), `difficulty.integration.test.ts` (on vs off
across builder, library, taking, results, student lists and profile; stored values kept).

## Prototype parity

See the shared checklist in [content_library.md](content_library.md#prototype-parity-content-quizzes-ai-content-difficulty).
