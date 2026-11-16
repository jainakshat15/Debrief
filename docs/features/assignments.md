# Assignments and grading (`assignments`)

Teachers create assignments (instructions, files, audience, deadline, late policy, marks, submission types and file
limits, difficulty, optional rubric, reminders), share them, track who handed in, extend deadlines per student, send
reminders, and grade with feedback (one by one in a side-by-side viewer, or in bulk). Students see their work, hand in
text and files, resubmit until graded, see grades and feedback, and can ask for a regrade.

Code: `src/features/assignments/` — `policy.ts` (pure rules), `schemas.ts` (zod, shared by forms and actions),
`zoned-time.ts` (deadline pickers in the teacher's zone), `server/teacher.ts`, `server/material.ts` (study material), `server/grading.ts`, `server/student.ts`, `server/reminders.ts`, `server/roster.ts`,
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
- **Reminders**: one click (`Remind N students`), per row (`Remind` on the tracking page), per column (`Remind N` in the
  class Submissions grid, before the deadline) or the scheduled `assignments.remind` job at `dueAt − N hours` (dedupe
  key per assignment and time; skipped if the assignment changed or closed). `remindStudentsAction({ assignmentId,
  studentIds? })`; **at most one reminder per student per assignment per day** (the teacher's day): students already
  reminded today are skipped and counted in `alreadyReminded`. The reminder is remembered on the submission row
  (`remindedAt`; a row with status `opened` and no `openedAt` means "not started").
- **Deadlines in the teacher's time zone**: the deadline, late-work and extension pickers show and read times in the
  teacher's zone (`ctx.timeZone`), not the device's, and say so under the field ("Times are in Asia/Kolkata (IST)").
  `zoned-time.ts` maps an instant to a device-local "wall clock" Date for `DateTimePicker` and back
  (`toWallClock` / `fromWallClock`, via `lib/dates`). A new assignment defaults to 23:59 five days out in that zone.
- **Syllabus links** (only with `syllabus` on): subject → chapter (`SubjectChapterPicker`, subjects studied by the
  picked batches first) and the chapter's topics (`TopicPicker`) from `@/features/syllabus/client`, data from
  `getSyllabusPickerData`. The server checks they belong to the workspace and fit together (topics in the chapter).
  Students see the topic names when the teacher's `syllabus` student side is on.
- **Study material** (only with `content_library` on): items from the teacher's library (not ones the AI is still
  writing, failed or skipped) picked in a searchable list and stored in `contentItemIds`. Sending the assignment shares
  them with the same batches / students through `content_library`'s `shareItems` (drafts are published by sharing);
  material added to an already-sent assignment, and students added to it, are shared then. Students see the material
  on the assignment only when the library would show it to them (`loadStudentItems`: shared, open, not revoked,
  teacher's student side on) and open it at `/learn/content/[id]` (`/learn/quizzes/[id]` for quizzes).
- **Difficulty** uses `DifficultyField` from `@/features/difficulty` (renders nothing when `difficulty` is off).
- **Off means kept**: saving while `syllabus`, `content_library` or `difficulty` is off leaves the stored links and
  level untouched; they come back when the feature is turned on again.
- **Notifications** (feature `assignments`): `assignments.shared`, `.reminder`, `.graded`, `.returned` to students;
  `.submitted`, `.regrade_requested` to the teacher.

## Gating

Nav (teacher: Assignments; student: Assignments, My marks), pages (`teacherPage` / `studentPage` guards render
"Assignments and grading isn't turned on"), every action (`defineAction({ feature: 'assignments' })`), student
resources re-checked per owner (`requireStudentFeature`), the reminder job (`feature`), notifications, file access,
dashboard counter + panel and assistant tools (student home: assignments show in student_portal's "Due next", which
reads `listStudentWork`; assignments has no home block of its own). Quiz items in the "Work to grade" queue come from
`listUngradedQuizAnswers` (`@/features/quizzes`, one item per attempt with written answers waiting, linking to the quiz
grading page) and only with `quizzes` on;
difficulty only with `difficulty` on; class picker only with `scheduling` on; subject / chapter / topic pickers only
with `syllabus` on (student topic names: the teacher's `syllabus` student side); study material picker, sharing and the
student's material list only with `content_library` on (`server/material.ts` checks `isEnabled` itself).

**Deadlines on the calendar** (`calendarEvents: assignments.deadlines` → `calendar-events.contribution.ts`): teachers
see their own assignments due in the calendar window in the active workspace (drafts dashed, "Draft due"; shared and
closed ones solid, "Due"), linking to `/teach/assignments/[id]`; students see shared/closed assignments for their
batches or them, only from teachers whose student side of `assignments` is on (the calendar passes those teachers),
linking to `/learn/assignments/[id]`. Only when `assignments` and `scheduling` are effective. Tested in
`src/features/scheduling/server/calendar-events.test.ts`.

## Assistant tools

Read: `assignments_work_to_grade`, `assignments_status`. Action (confirmation): `assignments_create`,
`assignments_share`, `assignments_remind_missing`, `assignments_extend_deadline`, `assignments_grade`.

## Tests

`policy.test.ts` (late policy maths, extensions, state machine, file limits) and
`assignments.integration.test.ts` (share → submit → grade with notifications and the ledger, resubmit until graded,
return for redo, reminders only to students who owe work, bulk grade skips, late penalty end to end, extensions,
file limits before upload and on submit, file access, gating at platform / institute / teacher level and for
students, tenant isolation), `zoned-time.test.ts` (picker ↔ instant conversion in several zones, default deadline,
zone note) and `integrations.integration.test.ts` (syllabus links + material + difficulty saved; wrong chapter
topics, other teachers' items and unfinished AI drafts rejected; material shared on send and on later edits, students
see only what's shared with them; features off → no pickers, stored values kept, students lose the material). E2E: `tests/e2e/work-assignments.spec.ts`.

## Prototype parity (`admin.html#assignments`, `#task`, `participant.html#tasks`, `#task`, `#grades`)

| Prototype | Here | Status |
|---|---|---|
| Assignments list: header copy, filter chips, columns, Submissions meter, empty state | `/teach/assignments` | done |
| New / Edit assignment modal | full page form (`/new`, `/[id]/edit`) | done as a page (long form; works better on phones). Fields per prototype plus draft, late policy, file limits, reminder, rubric |
| Topics / subject / chapter pickers, study material | form | done (gated by `syllabus` / `content_library`) |
| "Draft with AI" | form, above the instructions | done: `DraftAssignmentButton` from `@/features/ai_content/client` (only with `ai_content` on) drafts title, instructions, marks and a rubric from the linked class or topics; nothing saved until the teacher saves |
| Tracking page: chips, Instructions, KPIs, Submissions table + pills, Grade/Review/Remind, Delete confirm copy | `/teach/assignments/[id]` | done: per-row Remind ("Reminded today" after) plus Remind N students; rows offer Extend |
| Grade modal | side-by-side grader page | done (plan requirement), same labels/defaults (80%), plus rubric and return for redo |
| Student Assignments list, detail, submit/resubmit, late note, toasts | `/learn/assignments(/[id])` | done |
| Study material on the student detail | `/learn/assignments/[id]` | done (only items the library lets the student see) |
| My marks | `/learn/marks` | done |
| Class tab "Submissions" grid (`#class-grades`) | class tab **Submissions** (teacher) | done: KPIs (assignments sent, average score, waiting for your grade, missed deadlines), the class’s assignments with hand-in counts and Grade, and the student × assignment grid with state, mark and total, plus the summary (Read, `summaries` on) and every item
shared for the class (Done / Opened, `content_library` on; quizzes also need `quizzes`) from `server/class-progress.ts`,
and a "Work done" footer with per-column % and "Remind N". "Assign & share" is split: assignments here (New assignment for this class), content on the Content tab |

## Plan 12 additions (parity group B)

- **Draft with AI** (`ai_content`): see `docs/features/ai_content.md#draft-an-assignment`. The form shows the button
  only when `formOptions(ctx).aiDraft` (= `ai_content` effective).
- **Summary read**: a student opening a published summary records the usage event `summaries.summary_read`
  (`{ classId }`, once per student and class; `recordSummaryRead` from `@/features/scheduling`, called by the class
  page). `classCompletion` reads it for the grid's summary column.
- Tests: `parity-b.integration.test.ts` (per-row remind, dedupe per day and the next day, bulk skips who was reminded,
  unknown student / other tenant → NOT_FOUND, off → FEATURE_DISABLED; grid summary + content columns, each hidden when
  its feature is off, other teacher's class empty). E2E: `tests/e2e/parity-b-assignments.spec.ts`.
