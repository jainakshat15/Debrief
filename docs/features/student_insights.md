# Student profiles and insights (`student_insights`)

The Students page (all of the teacher's students across their batches, with search, batch cards, a risk sort and a
"falling behind only" filter), the student profile (attendance, work and marks, topic understanding, score by
difficulty, classes, activity, private notes) and **falling-behind flags** with readable reasons that the teacher can
dismiss or snooze.

Code: `src/features/student_insights/` — `risk.ts` (pure rules), `server/data.ts` (reads shared tables),
`server/flags.ts` (compute/persist), `server/service.ts` (pages, notes, flags, thresholds), `server/jobs.ts`,
`actions.ts`, `schemas.ts`, `assistant.ts`, `seed.ts`, `components/`.

"My students" = students actively enrolled in a batch the teacher teaches (`batch_teachers`) in the active workspace.
The Students page and profile also show **students not in a batch** (`unbatchedStudents`): roster rows of the
workspace with no active enrollment in a live batch — all of them for workspace owners/admins, otherwise only the ones
the teacher added (`students.addedById`). They are not flagged (flags cover "my students" only).

## Routes and contributions

| Route / contribution | What |
|---|---|
| `/teach/students` | list (Attendance column only with `attendance`), batch cards + a "Not in a batch" card (`?batch=none`, with "Add to a batch" → `/teach/batches`), "Manage batches" → `/teach/batches`, search, sort Name / Risk, Falling behind only |
| `/teach/students/[id]` | hero, falling-behind alert (Dismiss 7/14/30 days or until back on track, Reopen), KPIs, Work and marks, Topic understanding (`quizzes` + `syllabus`), Score by difficulty (`difficulty`), Classes (`scheduling`, attendance pills with `attendance`), Private notes, Recent activity, Message (`messaging`) |
| dashboard counter `student_insights.falling-behind` | open flags, first names |
| dashboard panel `student_insights.falling-behind-list` | top 6 with reasons, "N more to watch" |
| settings section `student_insights.thresholds` | the five thresholds, Save (recomputes), Check again now |

### Action items on the profile

`server/action-items.ts` → `studentActionItems(ctx, studentId)`: the student's to-dos from this teacher's classes
(through their batches or a direct invite) — student action items of the summaries feature for everyone in the class
or for this student — once the class is ready and its summary is published with the Summary and Action items sections
on, i.e. what the student can see. Done = the student ticked it off (student_portal's `student_progress`, kind
`todo_done`), or, for a to-do aimed at this one student, the teacher ticked it on the class's Action items tab.
Shown as the KPI "Action items" (done / total) and a card (open ones first, 6 shown, links to the class's Action
items tab). Null (both hidden) when `summaries` is off; `FEATURE_DISABLED` without `student_insights`; another
teacher's student is `NOT_FOUND`. Tests: `src/features/student_portal/progress.integration.test.ts`.

## Falling-behind rules (`risk.ts`)

| Rule | Points | Reason text |
|---|---|---|
| each missed deadline (past the student's due date, never handed in) | 2 each | "Missed the deadline for “…”" / "2 missed deadlines" |
| average mark below `averagePct` (60) | 2 (4 if 15+ points below) | "Average score 52% (below 60%)" |
| attendance below `attendancePct` (75) over ≥ 2 classes (`attendance` on) | 2 | "Attended 3 of 6 classes (50%)" |
| latest two marks ≥ `scoreDropPts` (15) below the three before | 2 | "Scores fell from 78% to 52%" |
| no submission, quiz attempt or attended class for `inactiveDays` (14) | 2 | "No activity for 18 days" |

Flagged at `flagAt` (3) points. Badges: Far behind ≥ 5, Falling behind ≥ 3. Thresholds live in `insight_settings`
(per teacher; defaults when missing).

Flags (`student_flags`, one live flag per teacher + student + kind): computed by `student_insights.compute`
(per teacher, coalesced to one run per 5 minutes; enqueued after grading and threshold changes) and the nightly
`student_insights.nightly` sweep (01:30 India time; re-schedules itself; started by the seed and by visits to the
Students page). Not behind → resolved; dismissed → stays hidden until the snooze ends (then reopens if still behind)
or, without a snooze, until the student recovers.

## Private notes

`student_notes` rows are visible **only to their author** in the workspace (every query filters `orgId` +
`authorId`). They are reachable only through teacher actions/services (`auth: 'teacher'`); no student-facing
service, page, notification or assistant tool reads the table. Tests prove: the student gets `FORBIDDEN` on note
actions, nothing a student can load (assignment list/detail, marks) contains the note, another teacher gets
`NOT_FOUND` / an empty list, and e2e checks the student's pages and the teacher profile URL never show it.

## Gating

Nav (Students), pages (guard renders "isn't turned on"), all actions, both jobs (runner re-checks per teacher;
the compute handler re-resolves features), dashboard counter + panel, settings section, assistant tools. Each data
source is read only when its feature is on (assignments, quizzes, attendance, syllabus, difficulty, scheduling).

## Assistant tools

Read: `student_insights_falling_behind`, `student_insights_student_summary`. Action: `student_insights_add_note`.

## Tests

`risk.test.ts` (every rule, thresholds) and `insights.integration.test.ts` (flags with reasons, idempotent,
dismiss/snooze, thresholds resolve; job runs when on / skipped when off; private-notes isolation; gating at
teacher and platform level; cross-workspace NOT_FOUND; not-in-a-batch listing, profile and institute scoping). E2E: `tests/e2e/work-insights.spec.ts`.

## Prototype parity (`admin.html#students`, `#student`)

| Prototype | Here | Status |
|---|---|---|
| Header copy, batch cards, search, table columns with info tips, phone cards | `/teach/students` | done (+ Marks, risk status, sort and filter) |
| Import / Add student / New batch / Add to / Remove from batch / Invite | buttons link to `/teach/batches` | owned by the platform agent (P) |
| "Not in a batch" card | `/teach/students?batch=none` | done (owners/admins: whole roster; teachers: students they added) |
| Profile hero, KPIs, Work and marks, Topic understanding, Score by difficulty, Classes | `/teach/students/[id]` | done |
| Action items KPI/card | profile KPI "Action items" (n / m done) + "Action items" card (right column) | done (plan 12, `summaries` on) |
| Share with <Name> modal | "Share something" → new assignment for the student | changed: per-student sharing of content is not built |
| Private notes (compose, class link, pin, edit, inline delete, toasts, empty copy) | profile right column | done |
| Recent activity | profile | done (submissions, quizzes, attendance, joined) |
| Falling-behind flags, dismiss/snooze, thresholds | profile alert, settings section | new (plan) |
