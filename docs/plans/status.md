# Build status (integrator notes)

Updated 2026-11-14.

- Phase 1 (platform core + design system): merged into master, `npm run check` + `npm run build` green.
- Phase 2: seven agents in worktrees under `.claude/worktrees/` (branches `worktree-agent-*`).
  - W (assignments, student_insights, dashboard) and A (admin console): MERGED into master; their migrations replaced by one `drizzle/0001_phase2.sql`.
    Post-merge check NOT yet green: run `npm run typecheck` (runs `next typegen` first; bare tsc showed route-type errors) and fix the 1 failing node test.
  - P, C, R, K, M: in progress (resumed after a network outage; commit WIP regularly).
- Next: merge each branch, drop per-branch `drizzle/0001_*` migrations and regenerate one, run check/build/seed;
  then phase 3 (assistant, e2e + parity audit), phase 4 (review, Docker verification).

## Integration to-dos from phase-2 reports
1. lib/auth `getSession()`: await `headers()` before `getAuth()` so prerender without prod env works (W used `await connection()` as a workaround).
2. Keep W's rewrite of `src/features/registry.test.ts` ("tools only for effective features, unique names").
3. Add a recurring-job (cron) registry to `lib/jobs`; W's nightly insights job reschedules itself for now.
4. Dashboard: drop either class_qa "Open questions" panel or the Q&A part of "Waiting for your reply".
5. Assignment form: add topic/subject pickers (syllabus), study material (content_library), "Draft with AI" (ai_content) once those APIs merge.
6. Students page: link batch management to P's `/teach/batches`; add "Not in a batch".
7. Deadline pickers should use the teacher's time zone, not the device's.
8. AI budget hard stop: add a pre-call guard hook to `lib/ai` so every call runs `_admin`'s `assertWithinAiBudget` (A's request).
9. Usage-event names the admin dashboard counts (emit them in R/K/W/P): `recording.completed` (qty=minutes), `attendance.present` (qty=minutes),
   `quizzes.attempt_submitted`, `assignments.submitted`, `class_qa.question_asked`, `platform.signed_in`. See `docs/features/_admin.md`.
10. Seed sets `assistant` to beta (BrightPath + Elena) — revisit when the assistant ships.
11. When merging remaining branches: drop their `drizzle/0001_*` files, restore the journal from master, run `npx drizzle-kit generate --name <x>`.
