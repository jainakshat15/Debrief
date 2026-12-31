# Architecture

Debrief turns live classes into learning: teachers schedule and record classes, AI writes topic summaries and
learning content, students learn, practise and ask questions. A platform admin rolls features out and prices them.

This document is the contract every contributor (human or agent) builds against. If code and this document
disagree, fix one of them in the same change.

## Stack

| Concern | Choice |
|---|---|
| Runtime | Node 26, Next.js 16 (App Router, React 19, Server Components, Server Actions) |
| Language | TypeScript, `strict` + `noUncheckedIndexedAccess` |
| Styling | Tailwind CSS v4 on CSS-variable design tokens; themes via `data-theme` / `data-brand` |
| UI primitives | Radix UI (`radix-ui`), `lucide-react` icons, `class-variance-authority`, `tailwind-merge` |
| Forms | `react-hook-form` + `zod` (the same zod schema validates on the server) |
| Database | PostgreSQL + Drizzle ORM (`drizzle-kit` migrations). PGlite (in-process Postgres) for tests and zero-setup dev |
| Auth | Better Auth (email + password, Google), Drizzle adapter, database sessions |
| LLM | OpenRouter (OpenAI-compatible API), model chosen by **tier** per teacher |
| Teacher's own AI | A key of theirs (`src/lib/ai/cloud.ts`, hidden for now) or a model on their computer (`src/lib/ai/local.ts`, run by the desktop app). See `docs/ai.md` |
| Class recorder | Our Chrome extension (`extension/`): records the meeting tab and who spoke when, uploads to the teacher's Google Drive |
| Meeting bot (optional, on with `RECALL_API_KEY`) | Recall.ai (bots join Zoom / Meet / Teams links; webhooks deliver status, transcript, recording) |
| Files | Any S3-compatible store (AWS S3, Cloudflare R2, MinIO locally) |
| Email | Resend (console provider in dev and tests) |
| Jobs | Own Postgres-backed queue (`jobs` table, `FOR UPDATE SKIP LOCKED`), run by a worker process or a cron route |
| Tests | Vitest (unit + integration on PGlite), Playwright (end to end) |

## Deployment modes (all supported by the same code)

1. **Fully dockerised** — `docker compose up`: app, worker, Postgres, MinIO, Mailpit.
2. **Docker app + managed services** — app and worker images; `DATABASE_URL` points at Neon / RDS / Supabase, S3 or R2 for files.
3. **Fully managed (Vercel)** — Next.js on Vercel, managed Postgres, R2/S3; background jobs run from Vercel Cron hitting
   `/api/cron/jobs` (protected by `CRON_SECRET`). No long-running worker needed.

Nothing in app code may assume a long-running process, a writable local disk, or a specific host.

## Repository layout

```
debrief/
  AGENTS.md  CLAUDE.md            agent entry points (read first)
  docs/                           architecture, conventions, feature specs, plans, runbooks
  drizzle/                        generated SQL migrations (never hand-edit)
  docker/                         Dockerfile, compose files
  scripts/                        seed, create-admin, maintenance scripts
  src/
    app/                          routes only: thin pages/layouts that call feature code
      (public)/                   landing, pricing
      (auth)/                     sign-in, sign-up, invite/[token], verify, reset
      admin/                      platform admin console
      institute/[orgSlug]/        institute console
      teach/                      teacher app (active workspace in a cookie)
      learn/                      student app
      api/                        auth, webhooks, cron, health, files, assistant stream
    components/
      ui/                         design-system primitives (no data fetching, no feature imports)
      shell/                      app shells, nav, workspace switcher, theme switch
    lib/                          platform core (no feature imports)
      env.ts  errors.ts  logger.ts  result.ts  validation.ts  ids.ts  dates.ts  money.ts
      db/                         client (postgres | pglite), transaction helper, test db
      auth/                       Better Auth server + client, session helpers
      context/                    getViewer(), getTeacherContext(), getStudentContext(), getInstituteContext()
      rbac/                       roles and permission checks
      features/                   feature keys, catalog (names, deps, prices), entitlement engine, FeatureGate, guards
      actions/                    defineAction() — the only way to write a server action
      routes/                     defineRoute() — the only way to write a route handler
      jobs/                       queue, defineJob(), worker loop, cron drain
      ai/                         OpenRouter gateway, tiers, structured output, tool calling, usage metering
      recall/                     Recall.ai client, webhook verification
      storage/                    S3 client, presigned upload/download
      email/                      provider interface, templates
      notifications/              notify() — writes in-app notifications, sends email when enabled
      usage/                      track() usage events for the admin dashboard
      billing/                    pricing engine (feature prices → teacher monthly cost)
    db/
      schema/                     Drizzle tables, one file per domain (see "Data model")
      schema.ts                   re-exports every schema file
    features/                     one folder per feature module (see docs/features/README.md)
      registry.ts                 the list of all module manifests (+ jobs.ts, assistant-tools.ts, seeds.ts aggregators)
      _platform/  _admin/         always-on core modules (core screens, admin console) with the same shape
      <feature>/
        manifest.ts               key, name, dependencies, price, nav, assistant tools
        server/                   services (business logic), queries, jobs — server-only
        actions.ts                server actions built with defineAction()
        components/               feature UI
        schemas.ts                zod input schemas shared by forms and actions
        *.test.ts                 tests next to the code
    proxy.ts                      Next 16 proxy: signed-out redirect, x-pathname header for server components
    worker/index.ts               long-running job worker (Docker modes)
  tests/e2e/                      Playwright specs
```

### Layering rules (enforced by ESLint `no-restricted-imports` where possible)

- `components/ui` imports nothing from `lib/*` server code, `features/*` or `db/*`.
- `lib/*` never imports from `features/*` (the registry is the only bridge, and lives in `features/`).
- A feature may import another feature only through that feature's `index.ts` public API (server) or its
  `client.ts` / `ui.ts` entries (React components and client helpers). `index.ts` must never export
  components: jobs, the worker, seeds and scripts load it outside Next.js (lint rule + `npm run check:server-entries`), and only if it
  declares it in `manifest.dependsOn` (or checks `isEnabled()` before using it — optional integrations).
- `app/*` route files stay thin: resolve context, call a feature query, render feature components.
- Anything that touches the database, secrets or the AI gateway carries `import 'server-only'`.

## Request lifecycle and error handling

Every server entry point goes through one of three wrappers. Never write a bare server action or route handler.

| Entry point | Wrapper | Does |
|---|---|---|
| Server action | `defineAction({ input, feature?, auth, handler })` | session → role check → **feature check** → zod validation → handler → `ActionResult` |
| Route handler | `defineRoute({ auth?, feature?, input?, handler })` | same, returns JSON `{ ok, data \| error }` with correct HTTP status |
| Job | `defineJob({ name, feature?, handler, retry })` | re-checks the feature for the owning teacher before running; retries with backoff; dead-letters |

- Business errors are thrown as `AppError` (`lib/errors.ts`) with a code:
  `UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | VALIDATION | CONFLICT | FEATURE_DISABLED | LIMIT_REACHED | RATE_LIMITED | EXTERNAL_SERVICE | INTERNAL`.
- Wrappers convert `AppError` to a typed result; unknown errors are logged with a request id and returned as `INTERNAL`
  with a safe message (never leak stack traces or SQL).
- Server Components call queries that throw `AppError`; route segments have `error.tsx` / `not-found.tsx` boundaries
  that render the design-system `ErrorState` with the right copy (`FEATURE_DISABLED` renders an "isn't turned on" state
  with a link to the teacher's feature settings).
- Client code calls actions through `useAction()` which handles pending state, field errors (mapped into the form),
  and toasts.
- External services (OpenRouter, Recall, S3, Resend) are wrapped with timeouts, retries for idempotent calls, and
  converted to `EXTERNAL_SERVICE` errors with the provider name.
- Logging: `logger` (pino-style JSON) with `requestId`, `userId`, `orgId`, `feature`. No PII in logs beyond ids.

## Identity, workspaces and roles

- **User** — one account per person (Better Auth `user` table). `platformRole: 'admin' | null`.
- **Organization** (a workspace) — `type: 'personal' | 'institute'`.
  - Every teacher gets a **personal workspace** automatically at sign-up as a teacher. It is their "own institute".
  - An **institute** is a shared workspace owned by an institute owner; teachers and students can join several.
- **Membership** — `(orgId, userId, role)` with `role: 'owner' | 'admin' | 'teacher' | 'student'`. A person can be a
  teacher in one workspace and a student in another.
- A student joins through a **batch invite** (link or email). Joining a batch makes them a `student` member of the
  batch's workspace. So a student is always at least in their teacher's workspace (personal or institute).
- **Batch** — a group of students in one workspace, taught by one or more teachers. Core, not a feature.
- Teachers work inside one **active workspace** at a time (`/teach`, switcher in the top bar, stored in a cookie and
  validated on every request; switching also saves it as the teacher's last-used workspace, so a new device or
  session opens there — else the most active workspace, else personal). Students see all their batches across
  workspaces in `/learn`.

## Feature modularity (the most important rule)

See `docs/features/README.md` for the full contract. In short, a feature is **on for a teacher in a workspace** when:

```
platform.enabled(feature)                              // admin super toggle (and rollout allows this teacher)
  && (workspace.type === 'personal' || institute.allows(feature))
  && teacher.selected(feature)                         // chosen at sign-up / in settings, from admin-enabled features
  && every dependency of the feature is on as well
```

Students get the student-facing side of a feature when it is on for the teacher who owns the batch/class/content.
Turning a feature off hides its UI, blocks its actions, routes, jobs, webhooks, notifications and assistant tools,
and keeps its data (turning it back on restores everything).

Billing: the admin prices each feature per month (INR). A teacher's monthly cost is the sum of their selected
features' prices plus the platform base fee, shown live while they choose. No payment provider yet: the billing
module exposes a `PaymentProvider` interface for later.

## AI

- All calls go through `lib/ai` → OpenRouter. Never call a model provider directly.
- **Model tiers**: `economy`, `standard`, `premium` (admin can add more). The admin maps each tier to an OpenRouter
  model id per task kind (`chat`, `generate`, `long_context`). Teachers pick their tier; the tier can also be
  restricted per workspace by the admin. Defaults live in `lib/ai/tiers.ts`; the admin can override them in the DB.
- Every call records `ai_usage` (user, workspace, feature, tier, model, tokens, cost) for metering and the admin
  dashboard. Features must pass their `feature` key.
- Structured output uses zod schemas (JSON schema mode, validated, one repair retry).
- Messages can be multimodal: text, images (`https:` or base64 data URLs) and PDFs (OpenRouter `file` parts), e.g.
  the syllabus import reads scanned PDFs and photos. Features cap attachment sizes.
- Tests use the `fake` provider (`AI_PROVIDER=fake`) with deterministic fixtures; never hit the network in tests.

## Background work

Long or external work (bot scheduling, transcript processing, summary and content generation, emails, digests) runs as
jobs. Server actions enqueue and return immediately; UI shows status from the database. Recurring work (nightly
insights, the daily digest) is declared with `defineSchedule` (cron in a time zone) and queued once per period by the
schedule registry that the worker, the inline poller and the cron route all tick. Jobs are idempotent (keyed by
`dedupeKey`) because webhooks and retries can deliver twice.

## Data model (domains → `src/db/schema/*.ts`)

| File | Tables (main) | Owner |
|---|---|---|
| `auth.ts` | users, sessions, accounts, verifications, rate_limits (Better Auth) | platform |
| `orgs.ts` | organizations, memberships, invites, teacher_profiles, student_profiles | platform |
| `features.ts` | platform_features, org_feature_policies, teacher_features, ai_tiers, pricing_settings | platform |
| `ops.ts` | jobs, audit_log, usage_events, ai_usage, notifications, files, webhook_events | platform |
| `batches.ts` | students (per-workspace roster), batches, batch_teachers, enrollments | platform (core) |
| `syllabus.ts` | subjects, chapters, topics, batch_subjects | syllabus |
| `classes.ts` | classes (scheduled/recorded sessions), class_batches, class_invites, plans, plan_items | scheduling, planner |
| `recordings.ts` | recordings (bot + upload), transcript_segments, participants, attendance | recording, attendance |
| `summaries.ts` | class_summaries, class_topics, class_moments, class_concepts, class_action_items | summaries |
| `content.ts` | content_folders, content_items (notes, flashcards, practice, files, quizzes), quizzes, quiz_questions, content_shares | content_library, quizzes, ai_content |
| `assessments.ts` | assignments, assignment_audiences, submissions, quiz_attempts, content_progress, grades | assignments, quizzes |
| `messaging.ts` | conversations, conversation_members, messages, class_questions, class_question_replies | messaging, class_qa |
| `insights.ts` | student_notes, student_flags | student_insights |
| `assistant.ts` | assistant_threads, assistant_messages, assistant_actions | assistant |

Every row that belongs to a tenant carries `orgId`, and every query filters by it (see `lib/db/scoped.ts`).
IDs are prefixed text ids (`cls_…`, `usr_…`) generated by `lib/ids.ts`. Timestamps are `timestamptz`.

Students: a person on a workspace roster is a `students` row (it can exist before they have an account); it links to
`users` when they accept an invite, which also makes them a `student` member of that workspace. All per-student data
references `students.id`. Sharing and assignment audiences target a whole batch or one student (`audience_kind`).

The full platform API (wrappers, contexts, engine, jobs, AI, Recall, storage…) and the phase-1 decisions are in
`docs/platform-api.md`.
