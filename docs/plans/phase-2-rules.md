# Phase 2 — rules for parallel agents

Seven agents build in parallel, each in its own git worktree, then the integrator merges. Follow these rules so the
merge is clean.

1. **Read first**: `AGENTS.md`, `docs/architecture.md`, `docs/features/README.md`, `docs/conventions.md`,
   `docs/platform-api.md` (the real platform API — use it, don't reinvent), `docs/design-system.md` (the real
   components — use them, don't restyle), your plan in `docs/plans/`, and the prototype files it names
   (`../prototype` relative to the repo root, i.e. `D:\Akshat\2026\meeting\prototype`). Next.js 16 docs:
   `node_modules/next/dist/docs/`.
2. **Own only your folders**: `src/features/<your keys>/**`, your route folders under `src/app/**` listed in your
   brief, your `src/db/schema/<domain>.ts` files, your `docs/features/<key>.md`, your e2e specs
   `tests/e2e/<area>-*.spec.ts`. Do not edit `src/lib/**`, `src/components/**`, `src/features/registry.ts`, other
   features' folders, or root config. If you truly need a platform change, implement the smallest local workaround
   and list the requested change under "Platform requests" in your final report.
3. **Cross-feature data**: other features are being built at the same time, so their `index.ts` APIs may not exist
   yet. Read shared tables (classes, batches, enrollments, students, topics…) directly with Drizzle in your own
   `server/` code, scoped by `orgId`. Integrate with another feature's UI only through the manifest contribution
   points (`classTabs`, `dashboardWidgets`, `studentHomeWidgets`, `settingsSections`, nav, `assistantTools`).
4. **Schema changes**: edit only your domain schema files. Run `npm run db:generate` locally so your tests run, and
   commit it — the integrator will drop per-branch migrations and regenerate one combined migration at merge.
   Never edit `drizzle/0000_init.sql`.
5. **Gating**: every feature is switchable end to end — follow the checklist in `docs/features/README.md` and prove it
   with tests (blocked when off at platform, institute and teacher level; other tenant denied).
6. **Quality**: strict types, no `any`, zod on every boundary, every error handled (typed `AppError`, inline field
   errors, toasts, empty / loading / error states), works in light and dark and at 360px, plain copy with `InfoTip`s
   where something is not obvious, accessible.
7. **AI and Recall**: only via `@/lib/ai` and `@/lib/recall`, with your `feature` key. Tests use the fake providers;
   never hit the network in tests.
8. **Seed**: add realistic demo data for your features in `src/features/<key>/seed.ts` (aggregated by the seed script),
   matching the prototype's story (BrightPath Academy, DSA Batch 7, Sneha, Aarav, Rohan …).
9. **Done when**: `npm run check` and `npm run build` pass in your worktree; `npm run db:seed` works; your feature docs
   are written; your work is committed on your branch (commit messages end with
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). Don't ask the user questions; decide and document.
10. **Final report**: branch, what works end to end (and how you verified it), routes added, contribution points used,
    schema changes, platform requests, known gaps.

## Route ownership

| Agent | Routes (under `src/app/`) | Server modules |
|---|---|---|
| P platform UI | `page.tsx`, `(public)/**`, `(auth)/**`, `teach/layout.tsx`, `teach/onboarding/**`, `teach/settings/**`, `teach/batches/**`, `learn/layout.tsx`, `learn/settings/**`, `learn/join/**`, `institute/**`, root `not-found.tsx` / `error.tsx` / `global-error.tsx` | `features/_platform` |
| A admin | `admin/**` | `features/_admin` |
| C classes | `teach/classes/**` (incl. the class detail layout with the tab registry), `teach/calendar/**`, `teach/syllabus/**`, `teach/planner/**`, `learn/classes/**`, `learn/calendar/**` | `scheduling`, `syllabus`, `planner` |
| R recording | `teach/questions/**`, `learn/questions/**` + class tabs via `classTabs` | `recording`, `attendance`, `summaries`, `class_qa` |
| K content | `teach/library/**`, `teach/quizzes/**`, `learn/content/**`, `learn/quizzes/**` + class tab "Content" | `content_library`, `ai_content`, `quizzes`, `difficulty` |
| W work & people | `teach/page.tsx` (dashboard), `teach/assignments/**`, `teach/grading/**`, `teach/students/**`, `learn/assignments/**`, `learn/marks/**` | `assignments`, `student_insights`, `dashboard` |
| M communication | `teach/messages/**`, `teach/notifications/**`, `learn/page.tsx` (student home), `learn/messages/**`, `learn/notifications/**` | `messaging`, `notifications`, `student_portal` |

Pages render inside the shells from `teach/layout.tsx` / `learn/layout.tsx` (agent P). Until P's layouts merge, your
pages render without a shell in your worktree — that's expected; build the page content only.
