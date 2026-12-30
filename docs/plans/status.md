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
  - R (recording, attendance, summaries, class_qa): MERGED. Class status machine unified (scheduling owns CLASS_TRANSITIONS); scheduling queues `recording.schedule-bot` on create/reschedule/cancel.
- Phase 4: e2e + feature matrix + parity audit MERGED (docs/parity.md; 188 e2e passed on the branch). Final master: typecheck + lint + 900 tests green.
- Phase 4: review fixes MERGED (20 high/medium findings fixed with regression tests; see docs/review/2026-11-15-security-correctness-review.md). Master: typecheck + lint + 803 tests green. E2E/parity agent still running.
- Phase 3: MERGED — AI assistant; platform to-dos (agent H). Combined: typecheck + lint + 749 tests green.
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
10. OPEN: seed sets `assistant` to beta (BrightPath + Elena); decide rollout default for the demo.
11. When merging remaining branches: drop their `drizzle/0001_*` files, restore the journal from master, run `npx drizzle-kit generate --name <x>`.
12. DONE: student_insights nightly (`30 1 * * *`) and the daily digest (`0 18 * * *`) are schedules; self-rescheduling and the page-visit/seed kicks removed.
13. DONE: `digest` email template (intro + titled item lists with links + button); the daily digest uses it.
14. DONE: `notify()` resolves each recipient's preferences (type → feature → caller default), emails instantly only when wanted and marks `emailedAt`; `notifyUsers()` is a thin layer (catalog defaults, dedupe, bell data).
15. DONE: the student home shows one block per concept: "Due next" (student_portal), "Your classes" (scheduling), "New for you" (content_library). All three are gated per teacher with the portal.
16. DONE: no cookie → last-used workspace (`teacher_profiles.lastActiveOrgId`, saved by `setActiveWorkspace`) → most active (batches + classes) → personal; seed opens Priya/Rahul/Fatima in BrightPath (migration `0002_last_active_workspace`).
17. DONE: messaging_list_chats + messaging_post_to_batch re-added by the assistant agent.
18. DONE: manifests' PascalCase lucide names go straight to the shell; `NAV_ICONS` is now a PascalCase-keyed typed map (only nav icons bundled), mapping removed from nav.tsx, `shell/nav.test.ts` checks every manifest icon resolves.
19. DONE: `src/proxy.ts` sets `x-pathname`/`x-search` and redirects signed-out visitors with the real `next`; the teacher shell redirects to onboarding on the server (`getRequestPathname()`). The route guard stays a `usePathname()` client check (server-rendered correctly) because layouts don't re-render on soft navigation.
20. DONE (simplified): assistant panel plugged via SHELL_SLOTS.assistantPanel; a `shellSlots` contribution kind is optional future cleanup.
21. DONE: PGlite and local files default to `DATA_DIR` (per-checkout folder in the user data dir, outside the repo).
22. DONE: elements with `data-sticky-footer` (FormActions sticky, onboarding footers) raise `--toast-bottom` on phones; the Toaster adds it to its offset.
23. DONE: cause was ThemeProvider's context changing after hydration and leaking into late-hydrating Suspense sections; `useTheme()` now reads the store per component with useSyncExternalStore (repro test in theme-switch.test.tsx).
24. DONE: removed "Quizzes to take" and "Work due"; "Due next" is built on `listStudentWork` + `listStudentQuizzes`. "Work to grade" now reads `listUngradedQuizAnswers` (one item per attempt) and its own quiz query is deleted.
25. DONE: assignment form uses `DifficultyField` and the content_library material picker (see #5).
26. DONE: quiz questions have a Section input; the quiz intro shows topic names; library filters live in the URL and there is a "Highest average score" sort.
27. DONE: the generate job checks the feature itself and marks drafts `skipped` (new generation state; the UI shows a warning with Try again).
28. DONE: kept `scheduling.upcoming-classes` and gave it portal gating and a "Live now" badge; removed `student_portal.your-classes` and its `upcomingClasses` query.
29. DONE: `ClassTab.statuses?: ClassStatus[]`, applied by `getClassTabs(features, audience, { status })` on the class page; documented in scheduling.md.
30. DONE: `classesHeaderActions` (rendered in the /teach/classes header — recording should contribute "Record by link" / "Upload a recording" there) and `calendarEvents` (teacher + student calendars, per-teacher student gating); assignments contributes deadlines.
31. DONE: `AiContentPart` (text / image / PDF `file`) for generate/generateObject/stream + `pdfEngine`; fake records parts; syllabus import reads scanned PDFs and photos (upload, ≤ 8 MB).
32. DONE: `variant: 'planned'` (dashed) on CalendarEventChip/CalendarAgenda, used for planner rows and draft deadlines; `ViewerLocaleProvider` (shells pass viewer zone) gives date components locale + "today/now" instead of device defaults.
33. DONE: `AUTH_RATE_LIMIT` (default on in production) and `AUTH_SIGN_IN_MAX_PER_MINUTE`; Playwright turns the limit off.
34. Seed meeting links must be valid Meet codes (letters, e.g. abc-defg-hij) so seeded classes get a bot.
35. Allow `@/features/<key>/ui` or fold R's `recording/ui.ts`, `class_qa/ui.ts` into `client.ts` (lint allows `/client` now).
36. lib/ai speech-to-text for uploaded recordings (Recall can't transcribe uploads); R's Transcriber is fake in dev, fails clearly in prod.
37. ids: add `smv` prefix for summary versions.
38. Class page must make the class's workspace active (R's actions run in the active workspace).
39. DONE: added ai_content.generate-from-class job + lib/context getTeacherContextForJob.
40. Copy Recall media to our S3 for retention (now streamed from Recall's presigned URL).
41. DONE: lib/ai toolSpec uses the input side of zod schemas (dates as ISO strings).
42. toSSE generic event type; fake provider unique tool-call ids; AssistantLauncher header action/subtitle props (assistant agent requests).
43. Assistant Change opens only simple fields — expose prefilled feature forms by URL so Change can open them.
44. Remaining usage events: recording.completed / attendance.present / class_qa.question_asked — verify R emits them (R said yes).

## Remaining (known, by decision or external dependency)
- Docker images/compose not run here (Docker Desktop not running); compose files validate with `docker compose config`.
- Real OpenRouter / Recall / Resend / S3 / Google need keys; all are behind interfaces with fakes for dev and tests.
- Speech-to-text on our server (Transcriber interface; none). The desktop app does it on the teacher's computer.
- Product decisions: lowering marks after grading; attendance minutes across two devices; per-teacher digest time;
  reminders honouring extensions.
- Prototype gaps listed in docs/parity.md (class-by-class charts, Draft with AI for assignments, per-row Remind,
  planner PDFs, speaker lanes, per-line transcript comments, Q&A cards in class chats, student progress bars).
