# Teacher dashboard (`dashboard`)

The teacher home at `/teach`: a greeting with a one-line status ("1 class later today · 4 things need you"), the four
counters, and panels contributed by every effective feature. When `dashboard` is off, `/teach` shows a plain list of
links (the teacher's nav) with a pointer to feature settings.

Code: `src/features/dashboard/` (page shell `components/home.tsx`, widget renderer `components/widget-slot.tsx`,
panels `components/panels.tsx`, data `server/dashboard.ts`, status line `server/home.ts`). Route: `src/app/teach/page.tsx`.

## Counter contract (`dashboardWidgets`, `kind: 'counter'`)

Each counter is contributed by the feature that owns its data, in its `manifest.ts`:

| Order | Widget id | Owner | Counts | Links to |
|---|---|---|---|---|
| 10 | `assignments.work-to-grade` | assignments | submissions waiting for marks + open regrade requests; with `quizzes` on, quiz attempts with written answers waiting for marks, read through quizzes' public `listUngradedQuizAnswers` (one per attempt) | `/teach/grading` |
| 20 | `summaries.classes-to-review` | summaries | the teacher's classes with `status = 'needs_review'` | `/teach/classes?status=needs_review` |
| 30 | `messaging.waiting-for-reply` | messaging | chats whose newest message is from a student (archived chats excluded) | `/teach/messages` |
| 40 | `student_insights.falling-behind` | student_insights | open `student_flags` for the teacher | `/teach/students?risk=1` |

Rules for a counter component (`load: () => import('./x.contribution')`):

1. Default export: an **async server component** taking `DashboardWidgetProps { orgId, teacherId }`.
2. It renders exactly **one `<Stat>`** from `@/components/ui` with `label`, `value`, `hint` (one short line),
   `info` (the InfoTip: what is counted and what to do), `tone`, `icon` and `href`. Zero is meaningful — render the
   tile with 0 and a calm hint ("Nothing waiting"), don't hide it.
3. It checks its own feature for the viewer (`getTeacherContext()` + `isEnabled`) and that `props` match the
   viewer's workspace; otherwise it returns `null`. The registry already drops contributions of features that are
   off, so this is defence in depth.
4. **Returning `null` means "not available".** For the well-known ids above whose owners haven't shipped a real
   component yet (`summaries.classes-to-review`, `messaging.waiting-for-reply` are phase-1 placeholders), the
   dashboard renders its **built-in fallback counter** (`components/fallback-counters.tsx`), which reads the shared
   tables itself, scoped by `orgId` + teacher and gated with `isEnabled(ctx, '<owner>')`. When the owner's component
   starts rendering a `<Stat>`, it wins automatically — no dashboard change needed.
5. A counter that throws renders a small "Couldn't load this" tile; the rest of the page still renders.

## Panels (`kind: 'panel'`)

A panel default-exports an async server component (same props) that renders one `Card` (or `null` to hide).
Placement by `order`: `< 50` main column, `50–99` side column, `≥ 100` full width below. Phones and ≤ 900px stack
everything in one column.

| Order | Panel | Owner | Shown when |
|---|---|---|---|
| 5 | Today & upcoming (today + next 7 days, Start class / Join link / Review class / View summary) | dashboard | `scheduling` on |
| 20 | Classes to review | dashboard (reads `classes`, `class_topics`) | `summaries` on and something to review |
| 30 | Work to grade (grouped by assignment, Grade now) | assignments | `assignments` on |
| 55 | Waiting for your reply (chats + class Q&A) | dashboard (reads messaging tables) | `messaging` on |
| 60 | Open questions | class_qa | `class_qa` on |
| 70 | Students falling behind (reasons, View student, "N more to watch") | student_insights | `student_insights` on |
| 100 | How your batches are doing — By batch (work done, average score, attendance; columns hide when their feature is off) | dashboard | always |
| 105 | Class by class — bar charts for the last 6 recorded classes (`needs_review` / `ready` / `completed`), oldest first: attendance % (`attendance`), average score on quizzes and graded work set from the class (`grades.classId`; `assignments` and/or `quizzes`), questions asked (`class_qa`). A batch picker (All batches + each batch with classes) filters classes and students. Amber bars below 75% attendance / 60% average; every chart has "Show as table" | dashboard | at least one of attendance, assignments/quizzes, class_qa on |
| 110 | Topics students struggle with (weak/mixed `class_topics`, Make practice when `ai_content`) | dashboard | `summaries` on |
| 120 | Syllabus covered (topic blocks per chapter with legend) | dashboard | `syllabus` on |
| 130 | Usage · last 30 days (full width): classes and minutes recorded + minutes per week (`recording`), AI spend in this workspace (`ai_usage`), the teacher's monthly AI budget meter (`checkAiBudget` from `@/features/_admin`, all workspaces, this calendar month; "No monthly cap" when none), active students (`usage_events` with role student attributed to the teacher), content made (`content_library`) | dashboard | always |

Below the two columns, panels pair up two per row in order (By batch + Class by class, Topics + Syllabus); a panel
left alone in its row and the Usage card span the full width (`belowSpans` in `components/home.tsx`). Data:
`server/insights.ts` (`classByClass`, `teacherUsage`), panels `components/insight-panels.tsx`, charts
`components/class-by-class.tsx` (client, design-system `BarChart`).

Overlap with class_qa (status #4): the "Waiting for your reply" panel lists unread chats **and** open class questions
the teacher hasn't replied to (with `class_qa` on), as in the prototype. `class_qa.open-questions` is still a
placeholder that renders nothing, so the panel keeps its Q&A part for now. When class_qa ships a real "Open questions"
panel, drop the `questions` half of `waitingForReply()` (server/dashboard.ts) and the "Class Q&A" rows, and change the
description to "Messages from students" — one place per concept.

## Gating

- Nav item "Dashboard" (`/teach`, exact) from the manifest. Off → `/teach` renders the links list.
- Every data function returns `null` when its source feature is off (`classesToReview`, `waitingForReply`,
  `upcomingClasses`, `weakTopics`, `syllabusCoverage`); `batchStats` requires `dashboard` and hides columns per
  feature. Panels call `contextFor(props)` which requires `dashboard`.
- No jobs, actions or assistant tools of its own (tools live with the features that own the data).

## Tests

`src/features/dashboard/dashboard.integration.test.ts`: the four counters in order; each hidden when its feature is
off; dashboard panels gone when `dashboard` is off; fallback counters (classes to review, waiting for your reply)
count correctly, render via `renderWidget` when the owner's placeholder returns null, and disappear when the owner
feature is off; work to grade counts quiz attempts with written answers waiting (via `listUngradedQuizAnswers`, one per
attempt, linking to the quiz grading page) only with `quizzes` on; tenant isolation; greeting time zone.
`insights.integration.test.ts`: Class by class values per class and per batch, each series null when its feature is
off, panel gone with no series / dashboard off, other teachers' classes never shown; usage counts (recordings in the
window, AI spend in this workspace, distinct active students, content made) and recording/content parts null when
off; panel pairing below the columns. E2E: `tests/e2e/parity-a-dashboard.spec.ts`.
E2E: `tests/e2e/work-assignments.spec.ts` (dashboard counters at 1440 and 390, no horizontal scroll).

## Prototype parity (`admin.html#dashboard`)

| Prototype | Here | Status |
|---|---|---|
| Eyebrow date, "Good morning/afternoon/evening, <First>", status line, Open calendar / Schedule a class | `/teach` header | done (buttons only with `scheduling`) |
| Four tiles with info tips and captions | counters | done (copy verbatim; falling-behind tip follows the teacher's thresholds) |
| Tile click scrolls to its card | tiles link to the full page (`/teach/grading`, `/teach/students?risk=1`, …) | changed: real pages exist now |
| Today & upcoming with row actions, "N more in the calendar", empty states | Today panel | done ("Start class" opens the class page; starting the bot belongs to recording) |
| Classes to review card | panel | done |
| Work to grade card (avatars, N waiting · oldest, Grade now) | assignments panel | done |
| Waiting for your reply card (chats + Class Q&A) | panel | done (fallback until messaging ships) |
| Students falling behind card (Far behind / Falling behind, reasons, View student, N more to watch) | insights panel | done |
| By batch table | How your batches are doing | done |
| Class by class charts | Class by class panel | done (plan 12): attendance, average score and questions asked per class, per batch, series gated by feature |
| Topics students struggle with | panel | done |
| Syllabus covered | panel | done (ready classes without AI topics count their planned topics) |
| Usage · last 30 days | Usage panel | done (plan 12): recordings, minutes per week, AI spend vs the monthly AI budget (instead of credits; there is no credit model), active students, content made. No "Usage details" page and no school-wide limits (those are admin-side) |
