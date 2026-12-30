<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Debrief — guide for coding agents

Debrief is a teaching platform: teachers schedule and record classes (Recall.ai bot), AI (via OpenRouter) writes topic
summaries and learning content, students learn, take quizzes, submit work and ask questions. A platform admin rolls
features out one by one and prices them; teachers pick the features they pay for.

## Read before you change anything

1. `docs/architecture.md` — stack, layout, layering, error handling, data model. **The contract.**
2. `docs/features/README.md` — the feature-module contract and gating checklist. **Every feature is switchable.**
3. `docs/conventions.md` — code, errors, UI copy, tests, git.
4. `docs/features/<key>.md` — the spec of the feature you are touching.
5. `docs/desktop.md` — when you touch `desktop/`, `/api/desktop/*` or `src/lib/desktop/`. The app shows the live website.
6. `docs/design-system.md` — tokens, themes and components. Build UI only from `@/components/ui`.

The original clickable prototype (behaviour and copy reference) is in `../prototype/` (`admin.html` = teacher,
`participant.html` = student, sources in `../prototype/src/`).

## Commands

```bash
npm install
cp .env.example .env.local        # fill what you need; defaults run fully local
npm run dev                       # app on http://localhost:3000 (uses PGlite when DATABASE_URL=pglite://…)
npm run worker                    # background job worker (Docker/VM modes)
npm run db:generate               # create a migration after editing src/db/schema/*
npm run db:migrate                # apply migrations
npm run db:seed                   # demo data: admin, institute, teachers, students, classes
npm run check                     # typecheck + lint + unit/integration tests  (must pass before commit)
npm run test:e2e                  # Playwright end-to-end
docker compose -f docker/compose.yml up   # full local stack: app, worker, Postgres, MinIO, Mailpit
```

Demo accounts after `npm run db:seed` are listed in `docs/runbook.md`.

## Rules that matter most

- **Gate every feature everywhere** (nav, pages, actions, routes, jobs, webhooks, notifications, assistant tools,
  cross-feature widgets). Use `defineAction({ feature })`, `defineRoute({ feature })`, `defineJob({ feature })`,
  `requireFeature()`, `<FeatureGate>`. A feature that is off must leave no visible trace and no working endpoint
  (only AI features show as a locked "Needs AI" card until the teacher connects an AI: `needsOwnAi`).
- **Never write a bare server action, route handler or job** — use the wrappers in `src/lib/actions`, `src/lib/routes`,
  `src/lib/jobs`. They handle auth, tenancy, feature checks, validation and error mapping.
- **Tenant scoping**: every query filters by `orgId`; check the viewer can see the row (teacher owns / student enrolled).
- **All LLM calls through `src/lib/ai`** with a `feature` key. All Recall calls through `src/lib/recall`.
- **UI only from `src/components/ui`** and tokens. Light, dark and brand themes, phone width (360px) must all work.
- **Handle every error**: typed `AppError`s, inline field errors, toasts, empty/loading/error states.
- Keep route files thin; logic lives in `src/features/<key>/server`.
- Tests next to code; run `npm run check` before you finish.

## Where things live

| I need to… | Go to |
|---|---|
| add/change a table | `src/db/schema/<domain>.ts`, then `npm run db:generate` |
| know who is calling | `src/lib/context` (`getViewer`, `getTeacherContext`, `getStudentContext`) |
| check a feature | `src/lib/features` (`isEnabled`, `requireFeature`, `FeatureGate`) |
| call an LLM | `src/lib/ai` (`ai.generate`, `ai.generateObject`, `ai.stream`) |
| run background work | `src/lib/jobs` (`defineJob`, `enqueue`) |
| send a notification/email | `src/lib/notifications` (`notify`) |
| record usage for the admin dashboard | `src/lib/usage` (`track`) |
| upload/download files | `src/lib/storage` |
| add a page to the teacher nav | the feature's `manifest.ts` (`nav.teacher`) |
| add an assistant tool | the feature's `assistant.ts`, referenced from its manifest |
