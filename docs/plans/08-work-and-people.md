# Plan 08 — Assignments, student insights, dashboard (agent W)

Features: `assignments`, `student_insights`, `dashboard`. Prototype references: `teacher/45-assign.js`,
`teacher/60-students.js`, `teacher/62-student-profile.js`, `teacher/10-dashboard.js`, `core/62-people-data.js`,
`core/63-insights-data.js`, `student/40-work.js`.

## assignments
- Create: title, instructions (rich text), attachments (S3), batches/students, deadline, late policy (allow until /
  penalty %), marks, submission types (text, files with type/size limits), difficulty (picker from `difficulty` when on),
  link to class/topic. Draft → shared; notify students.
- Tracking: submitted / late / missing / graded per student, reminders to missing students (one click + scheduled
  reminder job), extend deadline per student.
- Grading: side-by-side submission viewer (text + file preview/download), score, rubric (optional), feedback,
  return; bulk grade; regrade requests from students; "Work to grade" queue across assignments and quiz long answers
  (quizzes contributes its items through an exported function when on).
- Student: assignment list (due, done, graded), submit/resubmit before deadline, see grade and feedback.

## student_insights
- Students page (all students across batches with search, filters, sort by risk), student profile: batches,
  attendance (if `attendance`), marks (assignments + quizzes), score by difficulty (component from `difficulty` when
  on), weak topics (from quiz/assignment topics when `syllabus`), activity timeline, private notes (teacher only,
  never visible to the student), messages shortcut (if `messaging`).
- **Falling behind** flags computed by a nightly job + on events: attendance below threshold, missing work, falling
  scores, inactive N days — each with a human reason; teacher can dismiss/snooze. Thresholds in teacher settings.

## dashboard
- Teacher home (`/teach`): four counters with `InfoTip`s — **Work to grade**, **Classes to review**, **Waiting for your
  reply**, **Students falling behind** — each contributed by the owning feature through a counter registry
  (`dashboardWidgets` in manifests) and hidden when that feature is off; today and next 7 days; recent activity;
  quick actions. When `dashboard` is off, `/teach` shows a simple list of links instead.

## Assistant tools
Read: who is falling behind and why, how is <student> doing, what needs grading, assignment status. Actions:
create assignment, share, remind missing students, extend deadline, add private note, grade (with confirmation).

## Tests
Late policy math, deadline extension, submission state machine, file limits, grade return notifications, risk rules,
private notes never exposed to students (API + UI), counters correct and hidden when features off, tenant isolation.
