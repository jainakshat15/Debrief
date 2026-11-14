# Quizzes (`quizzes`)

Depends on `content_library`. Teachers build timed quizzes with six question types and share them like any library
item; students take them in a server-timed runner and see results per the teacher's settings. Long answers go to a
manual grading queue that feeds "Work to grade".

## What it does

- **Builder** (`/teach/quizzes/new`, `/teach/quizzes/[itemId]/edit`): title, instructions, class / subject / chapter /
  topics; questions of kinds _One answer_, _Several answers_, _True or false_, _Short answer_ (accepted answers,
  case/space/punctuation-insensitive), _Number_ (answer ± tolerance) and _Long answer_ (teacher-marked, model answer in
  the explanation); marks, explanation, hint, topic, section (free text on each question card, e.g. "Part A"; blank =
  none; shown above the question while taking), per-question seconds, difficulty; reorder / duplicate /
  delete; "Add questions with AI" and "Regenerate" (when `ai_content` is on); summary aside with total marks, time,
  difficulty mix and **Balance difficulty**; Preview as a student (the real runner, local only); Save / Save as draft.
- **Settings**: timer _none / whole quiz (minutes) / per question (seconds, per-question override) / both_; shuffle
  questions and options; attempts allowed (1, 2, 3, 5, unlimited — best score counts); show results _immediately /
  after the quiz closes / never_; pass mark %.
- **Taking** (`/learn/quizzes/[itemId]` → `/take/[attemptId]` → `/results/[attemptId]`): intro card (with the quiz's
  topic names — the item's topics, else its questions' topics; `getQuizIntro().topicNames`), start/resume,
  number navigator, answers saved as they go, countdown, auto-submit at time-out, results with review and explanations.
- **Results** (`/teach/quizzes/[itemId]`): shared-with / submitted / average / pass rate / needs grading, score
  distribution, per-question correctness, per-topic, score by difficulty, per-student table; Close / Reopen quiz.
- **Grading queue** (`/teach/quizzes/grading`): long answers waiting for marks; saving marks re-scores the attempt and
  writes the gradebook.

## Timers (server-authoritative)

`quiz_attempts` stores `startedAt`, `deadlineAt` (start + total time, capped by the share's close date or the teacher
closing the quiz), and for per-question timers `currentIndex` + `currentStartedAt`. The browser only displays the
countdown using the server time offset (`serverNow`). Pure logic in `lib/timer.ts`:

- Refresh / reopen: `getAttemptView` returns the same deadline; `resolvePosition` walks past questions whose time ran
  out while the tab was closed.
- Expiry: every read (`getAttemptView`, intro, list, start) finalizes an expired attempt as `auto_submitted`; the
  `quizzes.auto_submit` job (scheduled at deadline + grace, deduped per attempt) does it even if nobody looks.
- Late: answers and submits after deadline + 5 s grace are refused with CONFLICT ("Time's up. Your answers were
  submitted.") — only answers saved in time count. Per-question: an answer for a question that isn't current is refused
  ("Your answer is locked").

Shuffles are seeded by the attempt id (`lib/shuffle.ts`): the same attempt always shows the same order.

## Grading

`lib/grading.ts` (pure): single/true-false exact, multi exact set (no partial credit), short normalized match, numeric
within tolerance, long pending until marked (empty long answers score 0). A long answer counts as "right" for counts
and difficulty scores at ≥ half marks. The student's **best** finished attempt goes to `grades` (`source = 'quiz'`,
`sourceId = content item id`).

## Data

`quizzes` (settings + `instructions`, `passMarkPct`, `closedAt`), `quiz_questions` (+ `numericAnswer`, `tolerance`,
`section`; kinds now include `numeric`, `long`; timer mode `both`), `quiz_attempts` (+ `deadlineAt`, `questionOrder`,
`optionOrders`, `currentIndex`, `currentStartedAt`, `needsGrading`, `gradedAt`, `gradedById`, `passed`), `grades`.

## Public API (`@/features/quizzes`, server)

- `listUngradedQuizAnswers(ctx, { itemId?, limit? })`, `countUngradedQuizAnswers(ctx)` — for "Work to grade" (empty
  when off). Each row has `href` to `/teach/quizzes/grading?attempt=…`. Assignments' grading queue / dashboard
  counter read quiz work only through this (one queue item per attempt, its pending answers grouped).
- `listStudentQuizzes(ctx)` → `StudentQuizRow[]` (state `todo` / `in_progress` / `done` / `closed`, close date,
  resume attempt, `teacherId` + `orgId` of the owner) — used by the student home's "Due next" (student_portal),
  which scopes rows to teachers with the portal on. Quizzes has no student home block of its own.
- `getStudentScoreByDifficulty(ctx, studentId)` and `<StudentScoreByDifficulty ctx studentId />` — student profile.
- `listTeacherQuizzes`, `gradeQuizAnswer`, `loadQuiz`, `createQuizShell`, `setQuizQuestions` (used by `ai_content`).

## Gating

Nav items (teacher + student) from the manifest; every page uses `teacherPage/studentPage(…, ['content_library',
'quizzes'])`; every action `feature: 'quizzes'`; students additionally only see quizzes whose teacher has `quizzes` on
(`loadStudentItems`); the auto-submit job re-checks the feature; notifications use the `quizzes` key; the quiz type is
hidden from the library, create menus, filters and class tabs when off (even with `content_library` on).

## Tests

`lib/lib.test.ts` (quiz topics, every question type, timers incl. grace / refresh position, shuffle determinism),
`quizzes.integration.test.ts` (full flow, manual grading → gradebook, refresh keeps deadline, late answer/submit
rejected, auto-submit job, per-question locking, close quiz, hidden results, question sections + intro topic names + library average score, builder validation, quizzes off with
content library on, platform off, cross-tenant). E2E: `tests/e2e/content-quiz.spec.ts`.

## Prototype parity

See the shared checklist in [content_library.md](content_library.md#prototype-parity-content-quizzes-ai-content-difficulty).
