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
- Phase 3 running: assistant agent; platform to-dos agent (items below not owned by others). (resumed after a network outage; commit WIP regularly).
- Next: merge each branch, drop per-branch `drizzle/0001_*` migrations and regenerate one, run check/build/seed;
  then phase 3 (assistant, e2e + parity audit), phase 4 (review, Docker verification).

## Integration to-dos from phase-2 reports
1. DONE: getSession reads headers first.
2. Keep W's rewrite of `src/features/registry.test.ts` ("tools only for effective features, unique names").
3. Add a recurring-job (cron) registry to `lib/jobs`; W's nightly insights job reschedules itself for now.
4. Dashboard: drop either class_qa "Open questions" panel or the Q&A part of "Waiting for your reply".
5. Assignment form: add topic/subject pickers (syllabus), study material (content_library), "Draft with AI" (ai_content) once those APIs merge.
6. Students page: link batch management to P's `/teach/batches`; add "Not in a batch".
7. Deadline pickers should use the teacher's time zone, not the device's.
8. DONE: AI pre-call guard installed via src/features/platform-hooks.ts (test added in lib/ai/ai.test.ts; re-run when machine is idle).
9. Usage-event names the admin dashboard counts (emit them in R/K/W/P): `recording.completed` (qty=minutes), `attendance.present` (qty=minutes),
   `quizzes.attempt_submitted`, `assignments.submitted`, `class_qa.question_asked`, `platform.signed_in`. See `docs/features/_admin.md`.
10. Seed sets `assistant` to beta (BrightPath + Elena) — revisit when the assistant ships.
11. When merging remaining branches: drop their `drizzle/0001_*` files, restore the journal from master, run `npx drizzle-kit generate --name <x>`.
12. Recurring jobs: W (insights nightly) and M (daily digest) both self-reschedule — add a schedule registry to lib/jobs and move them.
13. Multi-line/digest email template in lib/email (M's digest uses the single-paragraph template).
14. notify() should apply notification preferences itself (today only messaging's notifyUsers() does).
15. Student home duplicates: M ships "Your classes" and "Due next"; drop overlapping placeholders from scheduling/assignments/quizzes at merge.
16. Teachers default to their personal workspace; seed/demo should open Priya in BrightPath (set default active workspace to last used).
17. Messaging assistant tools were removed by M because registry.test asserted none — re-add in phase 3 (list chats, post to batch).
18. Shell: accept manifest (PascalCase lucide) icon names directly; remove the mapping in _platform/shell/nav.tsx.
19. Add a proxy that sets `x-pathname` so the onboarding gate and route guard run on the server (today small client frames).
20. Add a `shellSlots` contribution kind (assistant panel still uses SHELL_SLOTS in _platform/shell/slots.tsx — wire when the assistant ships).
21. Dev: Turbopack loops when PGlite lives in `.data/pglite` inside the repo — move the default to outside the watched tree or ignore `.data`.
22. Toasts overlap sticky footer actions on phone pages without a tab bar (onboarding) — offset the Toaster.
23. Hydration warning on /teach/settings?section=account at 390px (ThemeSwitch).
24. Student home: K's "Quizzes to take" overlaps M's "Due next"; pick one. W's "Work to grade" should use K's `listUngradedQuizAnswers`/`countUngradedQuizAnswers` instead of its own quiz query.
25. Assignment form (W): use `DifficultyField` from `@/features/difficulty` and content pickers from content_library.
26. Quiz builder: add input for question sections; quiz intro: show topic names; library: keep filters in URL, add "Highest average score" sort.
27. ai_content drafts stay "queued" if the feature is turned off before the job runs — mark them skipped.
28. Student home: C's "Your classes" (scheduling.upcoming-classes) overlaps M's "Your classes" — keep one.
29. ClassTab: optional `statuses` filter to hide tabs per class status.
30. Contribution points: classes-page header actions (recording: "Record by link", "Upload a recording"); calendar events (assignment deadlines).
31. lib/ai: multimodal messages (scanned syllabus import from images/PDF scans).
32. CalendarEventChip: dashed "planned" variant; date components should take the viewer's locale by default (hydration mismatch otherwise).
33. Better Auth sign-in rate limit trips e2e runs on prod builds — raise limit / disable in test env.
34. Seed meeting links must be valid Meet codes (letters, e.g. abc-defg-hij) so seeded classes get a bot.
35. Allow `@/features/<key>/ui` or fold R's `recording/ui.ts`, `class_qa/ui.ts` into `client.ts` (lint allows `/client` now).
36. lib/ai speech-to-text for uploaded recordings (Recall can't transcribe uploads); R's Transcriber is fake in dev, fails clearly in prod.
37. ids: add `smv` prefix for summary versions.
38. Class page must make the class's workspace active (R's actions run in the active workspace).
39. Quick review "content to create now" enqueues `ai_content.generate-from-class` — verify K's job name matches.
40. Copy Recall media to our S3 for retention (now streamed from Recall's presigned URL).
