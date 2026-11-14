# Assignments and grading (`assignments`)

Teachers create assignments (instructions, files, audience, deadline, late policy, marks, submission types and file
limits, difficulty, optional rubric, reminders), share them, track who handed in, extend deadlines per student, send
reminders, and grade with feedback (one by one in a side-by-side viewer, or in bulk). Students see their work, hand in
text and files, resubmit until graded, see grades and feedback, and can ask for a regrade.

Code: `src/features/assignments/` — `policy.ts` (pure rules), `schemas.ts` (zod, shared by forms and actions),
`server/teacher.ts`, `server/grading.ts`, `server/student.ts`, `server/reminders.ts`, `server/roster.ts`,
`actions.ts`, `file-access.ts`, `assistant.ts`, `jobs.ts`, `seed.ts`, `components/` (teacher) and
`components/student/`.

## Routes

| Route | What |
|---|---|
| `/teach/assignments` | list with filter chips (All · To grade · Not linked to a class · per class), Work to grade, New assignment |
| `/teach/assignments/new` (`?classId=`) | create form: Save as draft / Create and send to students |
| `/teach/assignments/[id]` | tracking: instructions, KPIs (Submitted, To grade, Missed), submissions table (Grade / Review / Extend), Remind N students, Send / Edit / Close / Reopen / Delete |
| `/teach/assignments/[id]/edit` | edit form |
| `/teach/grading` | Work to grade queue across assignments (and quiz answers when `quizzes` is on), bulk grade |
| `/teach/grading/[submissionId]` | side-by-side grader: answer + files (inline preview for images/PDF) · marks / rubric / feedback, Save grade (and go to next), Return for a redo |
| `/learn/assignments` | student list sorted by deadline with status, due and marks chips |
| `/learn/assignments/[id]` | detail: files from the teacher, submit / resubmit (text + files), late notice, grade + feedback, regrade request |
| `/learn/marks` | My marks: every assignment (dash until marked) + quiz marks |

## Data (`src/db/schema/assessments.ts`)

`assignments` (+ `maxFiles`, `maxFileMb`, `fileKinds`, `allowLate`, `lateUntil`, `latePenaltyPct`, `rubric`,
`remindAt`, `lastRemindedAt`), `assignment_audiences` (batch or student), `submissions` (+ `attempts`,
`extendedDueAt`, `penaltyPct`, `rawScore`, `rubricScores`, `returnedAt`, `regradeRequestedAt/Reason/ResolvedAt`,
`remindedAt`), `grades` (ledger row per graded submission; insights and My marks read it).

## Rules

- **Late policy**: before the (possibly extended) due date work is on time. After it, it is accepted only with
  `allowLate`, until `lateUntil` (empty = any time); an extension past `lateUntil` moves the end of the window. Late
  work keeps the penalty in force at submit time; the final mark is `raw × (1 − penalty%)`, rounded to 2 decimals and
  clamped to 0…marks.
- **State machine** (`submissions.status`): `opened → submitted → graded`, `returned` = redo requested. Submit is
  allowed from none/opened/submitted/returned (resubmitting until graded); grade from submitted/graded (regrade);
  return from submitted/graded; regrade requests only on graded work. Shown states: assigned, missing, submitted,
  late, graded, returned.
- **File limits**: per assignment `maxFiles` (1–20), `maxFileMb` (1–100) and allowed kinds (PDF, images, Word,
  spreadsheets, slides, text, zip; empty = any document or image). Checked before handing out an upload URL and
  again on submit (files must be the student's own, `ready`, purpose `submission`).
- **Files** go through `@/lib/storage` (presigned PUT, then `PATCH /api/files/[id]`). `file-access.ts` lets the
  assignment's teacher read submitted files and students in the audience read the teacher's attachments.
- **Reminders**: one click (`Remind N students`) or the scheduled `assignments.remind` job at `dueAt − N hours`
  (dedupe key per assignment and time; skipped if the assignment changed or closed).
- **Notifications** (feature `assignments`): `assignments.shared`, `.reminder`, `.graded`, `.returned` to students;
  `.submitted`, `.regrade_requested` to the teacher.

## Gating

Nav (teacher: Assignments; student: Assignments, My marks), pages (`teacherPage` / `studentPage` guards render
"Assignments and grading isn't turned on"), every action (`defineAction({ feature: 'assignments' })`), student
resources re-checked per owner (`requireStudentFeature`), the reminder job (`feature`), notifications, file access,
dashboard counter + panel, student home widget and assistant tools. Quiz items in the queue only with `quizzes` on;
difficulty only with `difficulty` on; class picker only with `scheduling` on.

## Assistant tools

Read: `assignments_work_to_grade`, `assignments_status`. Action (confirmation): `assignments_create`,
`assignments_share`, `assignments_remind_missing`, `assignments_extend_deadline`, `assignments_grade`.

## Tests

`policy.test.ts` (late policy maths, extensions, state machine, file limits) and
`assignments.integration.test.ts` (share → submit → grade with notifications and the ledger, resubmit until graded,
return for redo, reminders only to students who owe work, bulk grade skips, late penalty end to end, extensions,
file limits before upload and on submit, file access, gating at platform / institute / teacher level and for
students, tenant isolation). E2E: `tests/e2e/work-assignments.spec.ts`.

## Prototype parity (`admin.html#assignments`, `#task`, `participant.html#tasks`, `#task`, `#grades`)

| Prototype | Here | Status |
|---|---|---|
| Assignments list: header copy, filter chips, columns, Submissions meter, empty state | `/teach/assignments` | done |
| New / Edit assignment modal | full page form (`/new`, `/[id]/edit`) | done as a page (long form; works better on phones). Fields per prototype plus draft, late policy, file limits, reminder, rubric |
| Topics / subject / chapter pickers, study material, "Draft with AI" | — | gap: needs syllabus / content / ai_content public APIs |
| Tracking page: chips, Instructions, KPIs, Submissions table + pills, Grade/Review/Remind, Delete confirm copy | `/teach/assignments/[id]` | done; Remind is for all missing students (one action) instead of per row; rows offer Extend |
| Grade modal | side-by-side grader page | done (plan requirement), same labels/defaults (80%), plus rubric and return for redo |
| Student Assignments list, detail, submit/resubmit, late note, toasts | `/learn/assignments(/[id])` | done |
| Study material on the student detail | — | gap (content items) |
| My marks | `/learn/marks` | done |
| Class tab "Assign & share" / "Submissions" grid | — | owned by the class page (agent C/K via `classTabs`); not built here |
