# Plan 05 — Classes, syllabus and planner (agent C)

Features: `scheduling`, `syllabus`, `planner`. Prototype references: `teacher/20-classes.js`, `teacher/30-class.js`
(header, tabs registry), `teacher/12-calendar.js`, `teacher/65-planner.js`, `teacher/15-onboarding.js` (syllabus with
AI), `student/10-home.js`, `student/20-class.js`, `core/20-state.js` (curriculum), `core/63-insights-data.js`.

## scheduling
- Teacher: classes list (upcoming / past / classes to review; filters by batch, subject, status; search), schedule a
  class (title, batches or specific students, subject/chapter/topics if `syllabus`, start, duration, meeting link
  with platform detection — Zoom/Meet/Teams, recurrence weekly with end date, invites to students by email and
  in-app), edit/cancel/reschedule (notify students), calendar month/week/agenda (agenda default on phones), class
  detail page shell with a **tab registry** other features plug into (`classTabs` in their manifests: Summary,
  Attendance, Recording, Content, Questions …) — build the registry in `src/features/scheduling/class-tabs.ts` reading
  from `src/features/registry.ts`.
- Student: upcoming classes on home, calendar, class page shell with join button (enabled 10 min before), RSVP.
- Jobs: reminders (24h and 15 min before, if `notifications`), auto-complete past classes without a recording.
- Exposes for others: `getClass(ctx, id)`, `listClasses(ctx, filter)`, class status transitions API used by
  `recording` (`markClassStatus`).

## syllabus
- Subject → chapter → topic tree per workspace (shared by the workspace's teachers; institute can share), drag to
  reorder, rename, archive; link subjects to batches.
- **AI import**: paste text or upload a PDF/DOCX/image of a syllabus → `ai.generateObject` → proposed tree the teacher
  reviews and edits before saving (diff against existing). Uses teacher's tier, feature `syllabus`.
- Pickers (`TopicPicker`, `SubjectChapterPicker`) exported for other features; topic coverage per batch
  (taught/not yet) computed from classes.

## planner
- Plan a chapter or a term for a batch: pick dates/weekdays/time, the planner distributes topics across sessions,
  detects clashes with existing classes and holidays (teacher-entered), lets the teacher edit, then schedules all as
  classes (transaction) or saves as draft. AI assist: "suggest a plan" from the syllabus and pace.
- Exposes `proposePlan()` and `schedulePlan()` for the assistant.

## Assistant tools (in each feature's `assistant.ts`)
Read: list classes this week, find a class, syllabus of a batch, coverage. Actions (confirm first): schedule class,
reschedule, cancel, create plan, schedule plan, add topics.

## Tests
Recurrence expansion and time zones (IST + DST zone), clash detection, invite fan-out, tenant isolation, gating
(scheduling off → classes pages show FeatureOffState, actions fail FEATURE_DISABLED), syllabus AI import with fake AI,
plan → schedule transaction.
