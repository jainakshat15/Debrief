# Plan 01 — Platform core (agent F1)

Build the server foundation every feature stands on. No feature UI. Read `docs/architecture.md`,
`docs/features/README.md`, `docs/conventions.md` first, and the Next.js 16 docs in `node_modules/next/dist/docs/`
for anything version-specific (route handlers, server actions, `after()`, caching, `proxy`/middleware, env).

## Deliverables

### 1. Tooling and config
- Dependencies: `drizzle-orm`, `drizzle-kit`, `postgres` (postgres.js), `@electric-sql/pglite`, `better-auth`, `zod`,
  `server-only`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `resend`, `pino`, `vitest`,
  `@vitest/coverage-v8`, `@playwright/test`, `tsx`, `prettier`, `svix` (Recall webhooks are Svix-signed — verify in Recall docs).
  Pin exact versions. Use the latest stable releases.
- `tsconfig`: strict, `noUncheckedIndexedAccess`, `target` ES2023, path alias `@/*`.
- ESLint flat config: next + typescript, `no-restricted-imports` for the layering rules in architecture.md,
  `no-console` (error). Prettier config. `.editorconfig`.
- Scripts in `package.json`: `dev`, `build`, `start`, `worker`, `typecheck`, `lint`, `format`, `test`, `test:watch`,
  `test:e2e`, `check` (typecheck + lint + test), `db:generate`, `db:migrate`, `db:push`, `db:seed`, `db:studio`,
  `admin:create`.
- `.env.example` documenting every variable; `src/lib/env.ts` validates with zod (separate server/client parts;
  fails fast with a readable message; sensible dev defaults: `DATABASE_URL=pglite://.data/pglite`, `AI_PROVIDER=fake`
  when no `OPENROUTER_API_KEY`, `RECALL_PROVIDER=fake` when no `RECALL_API_KEY`, `EMAIL_PROVIDER=console`,
  `STORAGE_PROVIDER=local-fs` in dev only (writes to `.data/files`; refuse in production)).

### 2. Core libraries (`src/lib`)
- `errors.ts`: `AppError` + codes + helper constructors + `toPublicError()` + HTTP status map.
- `result.ts`: `ActionResult<T>`, `ok()`, `fail()`.
- `logger.ts`: JSON logger with child loggers and request ids.
- `ids.ts`, `dates.ts` (format in time zone), `money.ts` (paise ↔ INR formatting), `validation.ts` (common zod pieces:
  id, email, slug, pagination, date range).
- `db/`: `getDb()` selecting postgres.js or PGlite from `DATABASE_URL`; `withTransaction()`; `createTestDb()` that
  spins a fresh PGlite and applies migrations (fast — reuse a migrated template per worker); `scoped.ts` helpers.
- `auth/`: Better Auth server config (email+password with email verification via `lib/email`, Google OAuth when env
  present, Drizzle adapter, sessions in DB, `additionalFields` for `platformRole`, `timeZone`), route handler at
  `app/api/auth/[...all]`, `auth-client.ts` for the browser, `getSession()`.
- `rbac/`: roles, `can(viewer, action, resource)` helpers for workspace roles.
- `context/`: `getViewer()` (user + memberships), `getTeacherContext()` (active workspace from cookie validated
  against memberships, teacher role required, effective feature set, AI tier), `getStudentContext()`,
  `getInstituteContext(slug)`, `getAdminContext()`. All cached per request (`React.cache`).
- `features/`:
  - `keys.ts` — the 18 keys from `docs/features/README.md` as a const tuple + `FeatureKey` type.
  - `types.ts` — `FeatureManifest`, `NavItem` (label, href, icon name, match, audience), `FeatureCategory`.
  - `engine.ts` — `resolveEffectiveFeatures({ userId, orgId })` implementing the three switches + rollout (beta
    allow-list by user or org) + dependency closure; `isEnabled(ctx, key)`, `requireFeature(ctx, key)`;
    `studentFeaturesFor({ teacherId, orgId })`; `validateSelection(selection)` (adds dependencies, rejects
    not-allowed); results cached per request; pure core function unit-tested exhaustively.
  - `feature-gate.tsx` — server component `<FeatureGate feature fallback?>`; plus a client provider
    `FeaturesProvider`/`useFeature(key)` hydrated from the server for client components.
- `actions/`: `defineAction({ input, auth: 'user'|'teacher'|'student'|'admin'|'institute-admin'|'public', feature?, handler })`
  → typed server action returning `ActionResult`; `useAction()` client hook (pending, field errors, toast hook-in point).
- `routes/`: `defineRoute(...)` for route handlers (JSON envelope, status codes, request id header).
- `jobs/`: `jobs` table queue: `enqueue(name, payload, { runAt, dedupeKey, orgId, teacherId })`, `defineJob({ name,
  feature?, schema, handler, maxAttempts, backoff })`, `runWorker()` (poll loop, `SKIP LOCKED`, concurrency, graceful
  shutdown, stuck-job reaper), `drainJobs({ max, timeMs })` used by `app/api/cron/jobs` (CRON_SECRET). Job registry
  collects jobs from features via `src/features/jobs.ts` (one import list, created now with empty arrays per feature).
- `ai/`: OpenRouter gateway (OpenAI-compatible `/chat/completions`, use `fetch`, no vendor SDK required):
  `generateText`, `generateObject(zodSchema)` (json_schema response format + validation + one repair retry),
  `streamText` (SSE → ReadableStream for the assistant), tool calling (function tools), timeouts, retries on 429/5xx,
  `AppError('EXTERNAL_SERVICE')`. Tiers: `tiers.ts` with defaults for `economy | standard | premium` × task kinds
  (`chat`, `generate`, `long_context`). Check https://openrouter.ai/api/v1/models for current model ids and pick
  sensible ones (e.g. a small fast model for economy, a Claude Sonnet-class model for standard, a Claude Opus-class model
  for premium). Admin overrides stored in `ai_tiers`. Usage metering into `ai_usage` (tokens + cost from OpenRouter's
  `usage` field). `fake` provider with deterministic fixtures keyed by task name for tests.
- `recall/`: Recall.ai client (create bot for a meeting URL with join time, get bot, list/download transcript and
  recording, participants/speaker timeline, delete bot), region base URL from env, webhook signature verification,
  typed payload schemas. Read the current Recall.ai API docs (docs.recall.ai) and follow them exactly. `fake` provider
  that simulates a bot lifecycle for dev/tests.
- `storage/`: `putObject`, `getSignedUploadUrl`, `getSignedDownloadUrl`, `deleteObject`; S3 provider + dev local-fs
  provider; `files` table rows for every stored object (owner, org, size, mime, purpose).
- `email/`: `sendEmail({ to, template, data })` with providers `resend` and `console`; simple React-free HTML templates
  in `email/templates/*.ts` (verify email, reset password, invite to batch, invite to institute, generic notification).
- `notifications/`: `notify({ ctx/teacherId, orgId, userIds, feature, type, title, body, href, email? })` → rows in
  `notifications` + optional email; suppressed when `feature` not effective or `notifications` feature off (in-app
  rows still written only if `notifications` on).
- `usage/`: `track(ctx, event, props)` → `usage_events` (append-only; event names `<feature>.<verb>`); `lib/usage/query.ts`
  aggregations for the admin dashboard (daily active teachers/students, events by feature, per teacher, per org).
- `billing/`: `priceFor(selection, settings)` → monthly cost breakdown in paise; `PaymentProvider` interface (no impl).
- `audit/`: `audit(ctx, action, target, diff)` for admin and settings changes.

### 3. Database schema (`src/db/schema/*.ts` + `src/db/schema.ts`)
Create **all** domain files listed in architecture.md with complete tables, indexes, foreign keys and enums, derived from
the prototype data model (`../prototype/src/core/20-state.js`, `61-65-*.js`, `30-content.js`, `36-difficulty.js`,
`40-media.js`, `50-messages.js`). Feature agents will extend their own files later; getting the shape right now
avoids merge conflicts. Include: difficulty (`easy|medium|hard|mixed` enum) on questions, quizzes, content items and
assignments; audience/sharing model (batch-wide or specific students); class lifecycle status
(`scheduled → bot_joining → recording → processing → needs_review → ready | failed | cancelled`); recording source
(`bot | link | upload`); quiz timers (per quiz / per question); submission statuses; message/question threads with
`atSeconds`; notifications; assistant threads/actions with status (`proposed | confirmed | done | cancelled | failed`).
Generate the initial migration. Seed `platform_features` with all 18 keys (status `on` in dev seed, prices from a
sensible default list) and default AI tiers.

### 4. Feature stubs
`src/features/registry.ts` importing a `manifest.ts` for each of the 18 features (folders created now, real names,
descriptions, dependencies, categories, default prices, nav items with planned routes, icon names from lucide).
`src/features/jobs.ts` and `src/features/assistant-tools.ts` aggregators (empty per-feature arrays imported from
each feature's `jobs.ts` / `assistant.ts` stub). Later phases only edit inside their own feature folders.

### 5. API routes
`api/auth/[...all]`, `api/health` (db ping, version), `api/cron/jobs` (drain), `api/webhooks/recall` (verify →
store `webhook_events` idempotently → enqueue `recording.webhook` job; the handler lives in the recording feature
later — register a stub job now), `api/files/upload-url` and `api/files/[id]` (signed redirects; permission check).

### 6. Ops
- `src/worker/index.ts` + `npm run worker`.
- `docker/Dockerfile` (multi-stage, Next standalone output, non-root, Node 26), `docker/compose.yml` (app, worker,
  postgres 17, minio + bucket init, mailpit), `docker/compose.services.yml` (only the services, for running the app
  on the host), `vercel.json` with the cron. `next.config.ts` `output: 'standalone'`, security headers.
- `scripts/seed.ts` — demo data close to the prototype: platform admin, institute "BrightPath Academy" (owner + 2
  teachers), an independent teacher with a personal workspace, ~12 students across batches, subjects/chapters/topics,
  a few classes in different states. Feature-specific demo data is added later by each feature in
  `src/features/<key>/seed.ts` (create stubs + an aggregator called by the seed script).
- `scripts/create-admin.ts`.
- `docs/runbook.md` — local setup (PGlite, Docker), env vars, the three deployment modes step by step, Recall webhook
  setup (public URL / tunnel), Google OAuth setup, seeding, demo accounts, backups, rotating secrets.

### 7. Tests
Vitest config with a PGlite test database helper. Tests for: errors mapping, env parsing, feature engine (all
switch combinations, dependency closure, rollout beta, institute policy, student derivation), defineAction (auth,
feature block, validation, error mapping), job queue (enqueue, dedupe, retry, skip when feature off, drain), AI gateway
(fake provider, structured output repair, usage recording; request mapping tested with a stubbed fetch), Recall
webhook verification, storage local provider, pricing engine. Playwright config (webServer = `npm run build && npm start`
with PGlite + fake providers) and one smoke spec (health + sign-in page renders).

## Out of scope
Pages and components (agent F2 and phase 2). Keep `src/app/page.tsx` as a placeholder.

## Done when
`npm run check` and `npm run build` pass; `npm run db:seed` works on PGlite; `docs/runbook.md` written; final report
lists the public APIs with their signatures (paste them into `docs/platform-api.md`).
