# Build status (integrator notes)

Updated 2026-11-14.

- Phase 1 (platform core + design system): merged into master, `npm run check` + `npm run build` green.
- Phase 2: seven agents in worktrees under `.claude/worktrees/` (branches `worktree-agent-*`).
  - W (assignments, student_insights, dashboard) and A (admin console): MERGED into master; their migrations replaced by one `drizzle/0001_phase2.sql`.
    Post-merge check NOT yet green: run `npm run typecheck` (runs `next typegen` first; bare tsc showed route-type errors) and fix the 1 failing node test.
  - M (messaging, notifications, student_portal): MERGED.
  - P (auth, onboarding, shells, settings, batches, institute console): MERGED; bell slot wired to the notifications feature.
  - K (content_library, ai_content, quizzes, difficulty): MERGED.
  - C (scheduling, syllabus, planner): MERGED. `@/features/<key>/client` entries now allowed (syllabus pickers moved).
  - R: in progress (resumed after a network outage; commit WIP regularly).
- Next: merge each branch, drop per-branch `drizzle/0001_*` migrations and regenerate one, run check/build/seed;
  then phase 3 (assistant, e2e + parity audit), phase 4 (review, Docker verification).

## Integration to-dos from phase-2 reports
1. DONE: getSession reads headers first.
2. DONE: W's rewrite kept (tools only for effective features, unique names); still green.
3. DONE: `defineSchedule` + `createScheduler` in lib/jobs (5-field cron per time zone, one run per period via dedupe key), ticked by the worker, inline poller and /api/cron/jobs.
4. DONE: kept the Q&A part of "Waiting for your reply" because `class_qa.open-questions` is still a null placeholder; docs/features/dashboard.md says what to drop once class_qa's panel ships.
5. DONE: assignment form has subject/chapter/topic pickers (syllabus) and study material (content_library, shared with the audience on send), each gated; "Draft with AI" skipped because ai_content has no assignment-drafting API.
6. DONE: Students page has a "Not in a batch" card/filter (`?batch=none`) and "Manage batches" / "Add to a batch" links to `/teach/batches`.
7. DONE: assignment deadline, late-until and extension pickers work in the teacher's time zone (`assignments/zoned-time.ts`, tested) and name it in the field help.
8. DONE: AI pre-call guard installed via src/features/platform-hooks.ts (test added in lib/ai/ai.test.ts; re-run when machine is idle).
9. PARTLY DONE: `assignments.submitted`, `quizzes.attempt_submitted` and now `platform.signed_in` (session create hook) are emitted; `recording.completed`, `attendance.present`, `class_qa.question_asked` belong to the recording/attendance/class_qa agent.
10. OPEN (assistant agent): seed sets `assistant` to beta (BrightPath + Elena) — revisit when the assistant ships.
11. When merging remaining branches: drop their `drizzle/0001_*` files, restore the journal from master, run `npx drizzle-kit generate --name <x>`.
12. DONE: student_insights nightly (`30 1 * * *`) and the daily digest (`0 18 * * *`) are schedules; self-rescheduling and the page-visit/seed kicks removed.
13. DONE: `digest` email template (intro + titled item lists with links + button); the daily digest uses it.
14. DONE: `notify()` resolves each recipient's preferences (type → feature → caller default), emails instantly only when wanted and marks `emailedAt`; `notifyUsers()` is a thin layer (catalog defaults, dedupe, bell data).
15. DONE: the student home shows one block per concept: "Due next" (student_portal), "Your classes" (scheduling), "New for you" (content_library). All three are gated per teacher with the portal.
16. Teachers default to their personal workspace; seed/demo should open Priya in BrightPath (set default active workspace to last used).
17. OPEN (assistant agent): messaging assistant tools (list chats, post to batch) — owned by the phase-3 assistant work.
18. Shell: accept manifest (PascalCase lucide) icon names directly; remove the mapping in _platform/shell/nav.tsx.
19. DONE: `src/proxy.ts` sets `x-pathname`/`x-search` and redirects signed-out visitors with the real `next`; the teacher shell redirects to onboarding on the server (`getRequestPathname()`). The route guard stays a `usePathname()` client check (server-rendered correctly) because layouts don't re-render on soft navigation.
20. OPEN (assistant agent): `shellSlots` contribution kind for the assistant panel (_platform/shell/slots.tsx).
21. DONE: PGlite and local files default to `DATA_DIR` (per-checkout folder in the user data dir, outside the repo).
22. Toasts overlap sticky footer actions on phone pages without a tab bar (onboarding) — offset the Toaster.
23. Hydration warning on /teach/settings?section=account at 390px (ThemeSwitch).
24. DONE: removed "Quizzes to take" and "Work due"; "Due next" is built on `listStudentWork` + `listStudentQuizzes`. "Work to grade" now reads `listUngradedQuizAnswers` (one item per attempt) and its own quiz query is deleted.
25. DONE: assignment form uses `DifficultyField` and the content_library material picker (see #5).
26. DONE: quiz questions have a Section input; the quiz intro shows topic names; library filters live in the URL and there is a "Highest average score" sort.
27. DONE: the generate job checks the feature itself and marks drafts `skipped` (new generation state; the UI shows a warning with Try again).
28. DONE: kept `scheduling.upcoming-classes` and gave it portal gating and a "Live now" badge; removed `student_portal.your-classes` and its `upcomingClasses` query.
29. ClassTab: optional `statuses` filter to hide tabs per class status.
30. Contribution points: classes-page header actions (recording: "Record by link", "Upload a recording"); calendar events (assignment deadlines).
31. lib/ai: multimodal messages (scanned syllabus import from images/PDF scans).
32. CalendarEventChip: dashed "planned" variant; date components should take the viewer's locale by default (hydration mismatch otherwise).
33. DONE: `AUTH_RATE_LIMIT` (default on in production) and `AUTH_SIGN_IN_MAX_PER_MINUTE`; Playwright turns the limit off.
