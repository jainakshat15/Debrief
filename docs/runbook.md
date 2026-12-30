# Runbook

How to run, deploy, seed and operate Debrief. Environment variables are documented in `.env.example` and validated by
`src/lib/env.ts` (the server refuses to start with a readable list of problems when something is wrong).

- [Local development](#local-development)
- [Demo data and accounts](#demo-data-and-accounts)
- [Deployment mode 1 — fully dockerised](#mode-1--fully-dockerised)
- [Deployment mode 2 — Docker app + managed services](#mode-2--docker-app--managed-services)
- [Deployment mode 3 — fully managed (Vercel)](#mode-3--fully-managed-vercel)
- [Environment variables](#environment-variables)
- [Background jobs](#background-jobs)
- [Class recorder setup](#class-recorder-setup)
- [Recall.ai setup](#recallai-setup)
- [Google sign-in setup](#google-sign-in-setup)
- [Email (Resend)](#email-resend)
- [Backups](#backups)
- [Rotating secrets](#rotating-secrets)
- [End-to-end tests (Playwright)](#end-to-end-tests-playwright)
- [Troubleshooting](#troubleshooting)

## Local development

Requirements: Node 26, npm 11. No database server needed.

```bash
npm install
cp .env.example .env.local     # defaults run fully local
npm run dev                    # http://localhost:3000
npm run db:seed                # demo data (stop `npm run dev` first when using PGlite — see below)
```

What the defaults give you:

| Concern | Local default |
|---|---|
| Database | PGlite (in-process Postgres) in `<DATA_DIR>/pglite`, migrated automatically on server start (`DB_AUTO_MIGRATE` defaults to true for PGlite) |
| AI | `AI_PROVIDER=fake` — deterministic fixtures, no network |
| Meeting bot | off without a Recall key; `RECALL_PROVIDER=fake` simulates one for demos |
| Email | `EMAIL_PROVIDER=console` — emails (with their links) are printed to the server log |
| Files | `STORAGE_PROVIDER=local-fs` — written to `<DATA_DIR>/files` (refused in production) |
| Jobs | `JOBS_INLINE` (default true for PGlite) — jobs run inside the app process |

`DATA_DIR` defaults to a per-checkout folder in your user data directory, outside the repository on purpose (the dev
server's file watcher recompiles in a loop when the database writes inside the watched tree):
`%LOCALAPPDATA%\debrief\<checkout>-<hash>` on Windows, `~/Library/Application Support/debrief/<checkout>-<hash>` on
macOS, `${XDG_DATA_HOME:-~/.local/share}/debrief/<checkout>-<hash>` on Linux. The server logs the PGlite directory on
start (`db: using PGlite`). Set `DATA_DIR` (or `DATABASE_URL=pglite://<dir>`) to put it elsewhere.

**PGlite is single-process.** Only one process may open the PGlite directory at a time. Stop `npm run dev` before running
`npm run db:seed`, `npm run db:migrate`, `npm run admin:create` or `npm run db:studio`, then start it again. To run the
app and a separate worker together, use Postgres (`docker compose -f docker/compose.services.yml up -d`, then point
`DATABASE_URL` at it — the matching `.env.local` values are in the header of that file).

Useful commands:

```bash
npm run check          # typecheck + lint + unit/integration tests (must pass before commit)
npm run db:generate    # after editing src/db/schema/*: writes a new SQL migration to drizzle/
npm run db:migrate     # apply migrations to DATABASE_URL
npm run db:studio      # browse the database
npm run worker         # job worker (Postgres only)
# reset local data: stop the app, then delete DATA_DIR (the folder logged as `db: using PGlite`, minus /pglite)
```

## Demo data and accounts

`npm run db:seed` creates a platform admin, the institute "BrightPath Academy" (owner + 2 teachers), an independent
teacher with a personal workspace, 14 students across 5 batches (4 with accounts), subjects/chapters/topics and a few classes in
different states. It also seeds `platform_features` (all 18 features `on` in the dev seed, with default prices) and the
default AI tiers. Feature modules add their own demo data through `src/features/<key>/seed.ts`.

All demo accounts use the password **`Debrief!2026`**.

| Role | Email |
|---|---|
| Platform admin | `admin@debrief.local` |
| BrightPath Academy owner + teacher | `priya.sharma@brightpath.example` |
| BrightPath teacher + workspace admin | `rahul.mehta@brightpath.example` |
| BrightPath teacher | `fatima.shaikh@brightpath.example` |
| Independent teacher (personal workspace) | `elena.brooks@example.com` |
| Student | `aarav.patel@student.example` |
| Student | `sneha.iyer@student.example` |
| Student | `kabir.singh@student.example` |
| Student | `riya.desai@student.example` |

More students exist on rosters without accounts (they get email-only delivery until they accept an invite).
Riya is a student in Elena's personal workspace; the other three are BrightPath students.

Re-running the seed on a seeded database is a no-op. Start over with `npm run db:seed -- --reset` (truncates every
table; refused when `NODE_ENV=production`) or, for PGlite, delete `<DATA_DIR>/pglite`.

Create a platform admin anywhere (local or production — `DATABASE_URL` decides):

```bash
npm run admin:create -- --email you@example.com --name "Your Name" --password 'a-long-password'
```

Never run `npm run db:seed` against production.

## Mode 1 — fully dockerised

Everything in containers: app, worker, Postgres 17, MinIO (S3), Mailpit.

```bash
docker compose -f docker/compose.yml up --build
```

- App: http://localhost:3000 · MinIO console: http://localhost:9001 (`debrief` / `debrief-secret`) · Mailpit: http://localhost:8025
- Startup order: `postgres` (healthy) → `migrate` (one-shot, applies `drizzle/`) → `app` + `worker`; `minio-init`
  creates the private `debrief` bucket.
- The app runs with `NODE_ENV=production`, so production rules apply (explicit providers, `BETTER_AUTH_SECRET`,
  `CRON_SECRET`). The compose file ships development placeholders; override them via your shell or `docker/.env`.
- Real providers: export `OPENROUTER_API_KEY` + `AI_PROVIDER=openrouter`, `RECALL_API_KEY` + `RECALL_WEBHOOK_SECRET`
  (turns the meeting bot on), `RESEND_API_KEY` + `EMAIL_PROVIDER=resend` before `up`.
- Seed demo data from the host against the compose Postgres:
  `DATABASE_URL=postgres://debrief:debrief@localhost:5432/debrief npm run db:seed`.

Images (from the repo root): `docker build -f docker/Dockerfile --target app|worker|migrate .`

| Target | Runs | Notes |
|---|---|---|
| `app` | `node server.js` (Next standalone) | non-root, `HEALTHCHECK` on `/api/health`, includes `drizzle/` |
| `worker` | `npm run worker` | full source + production `node_modules` (`tsx` is a runtime dependency) |
| `migrate` | `npm run db:migrate` | one-shot; run before every deploy |

No secrets are needed at build time; env vars are read when the server starts.

## Mode 2 — Docker app + managed services

Run the `app` and `worker` images (any container host: ECS, Fly, Render, Kubernetes, a VM) against managed services.

1. **Postgres** (Neon, RDS, Supabase, Cloud SQL). Set `DATABASE_URL=postgres://…?sslmode=require`. The client uses
   `prepare: false`, so transaction-mode poolers (PgBouncer, Supabase pooler, Neon pooled endpoint) work. Size
   `DB_POOL_MAX` × number of app/worker instances below the server's connection limit.
2. **Storage** (S3 or Cloudflare R2). Create a private bucket and an access key limited to it. Set `STORAGE_PROVIDER=s3`,
   `S3_BUCKET`, `S3_PREFIX` (folder in the bucket, default `debrief`), `S3_REGION` (`auto` for R2), `S3_ENDPOINT` (R2: `https://<account>.r2.cloudflarestorage.com`; unset for
   AWS), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. Browsers upload directly with presigned `PUT` URLs, so the bucket
   needs CORS:

   ```json
   [
     {
       "AllowedOrigins": ["https://app.example.com"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["content-type", "content-length", "x-amz-*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **Email**: `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` on a verified domain.
4. **Secrets**: `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `CRON_SECRET` (≥ 16 chars), `APP_URL` (public HTTPS URL).
5. **Deploy order**: run the `migrate` image (or `npm run db:migrate` from CI) → roll out `app` → roll out `worker`.
6. Jobs: run at least one `worker` (set `JOBS_INLINE=false`, the default for Postgres). Alternatively skip the worker and
   call `/api/cron/jobs` every minute from any scheduler with `Authorization: Bearer $CRON_SECRET`.

## Mode 3 — fully managed (Vercel)

No long-running processes: background jobs are drained by Vercel Cron hitting `/api/cron/jobs`.

1. Create managed Postgres (Neon via the Vercel marketplace, Supabase, RDS…) and an S3/R2 bucket (with the CORS above).
2. Import the repository in Vercel (framework: Next.js; build command `npm run build`; Node 26). `vercel.json` runs it in
   Singapore (`sin1`), next to the database; change `regions` if the database is elsewhere.
3. Set environment variables for Production (and Preview if used): `APP_URL`, `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`,
   `BETTER_AUTH_SECRET`, `CRON_SECRET`, `OPENROUTER_API_KEY`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (class recorder), `STORAGE_PROVIDER=s3` +
   `S3_*` (uploads), `RESEND_API_KEY`, `EMAIL_FROM`, and only for the meeting bot `RECALL_API_KEY`, `RECALL_REGION`,
   `RECALL_WEBHOOK_SECRET`.
   Leave `JOBS_INLINE` unset (true on Vercel). Never use `local-fs` storage or PGlite on Vercel (no writable disk).
4. Apply migrations before each deploy — from CI or locally. On a new database this also switches on the free features;
   AI features stay off for the platform; each teacher switches them on by connecting their own AI (Settings → AI). Turning
   them on in Admin → Features gives everyone AI at our cost:
   `DATABASE_URL=<production url> npm run db:migrate`.
5. Jobs: emails and other work run right after the request that queued them. Class reminders and retries wait for the next
   signed-in request, and `vercel.json` runs `/api/cron/jobs` once a day (18:30–19:30 IST), the most the **Hobby** plan
   allows. So with nobody online, a "starts in 15 minutes" reminder can be late. For on-time reminders, have a free
   scheduler (e.g. cron-job.org) call `https://<your host>/api/cron/jobs` every minute with
   `Authorization: Bearer <CRON_SECRET>`, or on Pro set the schedule to `* * * * *`. Hobby is for non-commercial use only:
   move to Pro before charging anyone.
6. Create the first admin: `DATABASE_URL=<production url> npm run admin:create -- --email … --name … --password …`.
7. Point the Google redirect URIs (and the Recall webhook, if used) at the Vercel domain (below).

## Environment variables

The full, commented list is in `.env.example`. Summary:

| Group | Variables | Required in production |
|---|---|---|
| App | `APP_URL`, `NEXT_PUBLIC_APP_URL`, `LOG_LEVEL` | `APP_URL` (should be set) |
| Database | `DATABASE_URL`, `DB_POOL_MAX`, `DB_AUTO_MIGRATE` | `DATABASE_URL` (Postgres) |
| Auth | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `AUTH_REQUIRE_EMAIL_VERIFICATION` | `BETTER_AUTH_SECRET` (≥ 32 chars) |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (Google sign-in and the class recorder's Drive), `EXTENSION_STORE_URL` | optional (both or neither); the class recorder needs them |
| AI | `AI_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES` | `OPENROUTER_API_KEY` or explicit `AI_PROVIDER=fake` |
| Recall.ai | `RECALL_PROVIDER`, `RECALL_API_KEY`, `RECALL_REGION`, `RECALL_BASE_URL`, `RECALL_WEBHOOK_SECRET`, `RECALL_BOT_NAME` | optional: no key = no meeting bot anywhere. With a key, `RECALL_WEBHOOK_SECRET` too |
| Storage | `STORAGE_PROVIDER`, `S3_BUCKET`, `S3_PREFIX`, `S3_REGION`, `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`, `LOCAL_FILES_DIR`, `MAX_UPLOAD_MB` | S3 settings for uploads to work (`local-fs` is refused) |
| Email | `EMAIL_PROVIDER`, `RESEND_API_KEY`, `EMAIL_FROM` | `RESEND_API_KEY` or explicit `EMAIL_PROVIDER=console` |
| Jobs | `CRON_SECRET`, `JOBS_INLINE`, `WORKER_CONCURRENCY`, `WORKER_POLL_MS`, `JOB_LOCK_TIMEOUT_MS` | `CRON_SECRET` (≥ 16 chars) |

## Background jobs

Jobs live in the `jobs` table (Postgres queue, claimed with `FOR UPDATE SKIP LOCKED`). Three ways to run them — the
same job code runs in all of them:

| Runner | When | How |
|---|---|---|
| Worker process | Docker / VM modes | `npm run worker` (or the `worker` image). Polls every `WORKER_POLL_MS`, runs up to `WORKER_CONCURRENCY` jobs in parallel |
| Cron route | Vercel, or any external scheduler | `GET/POST /api/cron/jobs` with `Authorization: Bearer $CRON_SECRET`; drains jobs for a bounded time per call |
| Inline | Local PGlite (`JOBS_INLINE=true`) | jobs run inside the app process after each enqueue, plus a background poller for delayed jobs |
| Inline on Vercel | default there | jobs run right after the request that queued them; delayed ones (reminders, retries) after the next signed-in request (at most once a minute), and the daily cron catches the rest |

Operational notes:

- **Graceful shutdown**: the worker stops claiming on `SIGTERM`/`SIGINT` and waits for running jobs to finish
  (compose gives it 60 s). Jobs interrupted by a hard kill are recovered by the reaper.
- **Stuck-job reaper**: a `running` job whose lock is older than `JOB_LOCK_TIMEOUT_MS` (default 15 min) is put back for
  retry (or marked `dead` when out of attempts).
- **Retries**: failures back off exponentially up to the job's `maxAttempts`; then the job becomes `dead`. Inspect with
  `select name, attempts, last_error from jobs where status = 'dead' order by updated_at desc;` and re-queue with
  `update jobs set status = 'queued', run_at = now(), attempts = 0 where id = '…';` after fixing the cause.
- **Feature switches**: a job whose feature is off for its teacher completes as `skipped` (no work done, data kept).
- **Idempotency**: enqueueing with a `dedupeKey` that already exists is a no-op, so webhook redeliveries and retries are
  safe.

## Class recorder setup

Teachers record online classes with our Chrome extension (`extension/`); videos go straight from their browser to
their own Google Drive, so there is no bot, storage or upload cost.

1. In [Google Cloud](https://console.cloud.google.com): create a project, enable the **Google Drive API**, and set up
   the OAuth consent screen with the scope `https://www.googleapis.com/auth/drive.file` (non-sensitive: Debrief sees
   only files it made and folders the teacher picks). **Publish the app**: in "Testing" mode Google disconnects
   everyone after 7 days.
2. Create an OAuth client of type **Web application** with the redirect URIs `<APP_URL>/api/auth/callback/google` and
   `<APP_URL>/api/drive/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Set `APP_URL` to the public address: the extension teachers download from `/teach/recorder` is made for it.
4. **Chrome Web Store** (recommended, so teachers install with one click and get updates): download the zip from
   `/teach/recorder` on the production site, remove `"key"` from its `manifest.json`, upload it, and set
   `EXTENSION_STORE_URL` to the store page. Until then teachers load the unzipped folder by hand.
5. A changed address or a new extension version means a new zip. Raise `version` in `extension/manifest.json` with
   every change; the setup page tells teachers on an older version to update.

Try it without Google: `npm run build && npm run test:recorder` runs the real extension in Chromium against a stand-in
for Google and for a Meet call. After changes to a meeting site (names or speaking marks missing), update
`extension/meeting.js` and check with a real call.

## Recall.ai setup

Optional. Without `RECALL_API_KEY` nothing about the bot is shown or runs. With it the bot costs money per hour, while
"Class recording" is free by default: set a price in Admin → Features first.


1. Create an API key in the Recall dashboard of your account's region (Developers → API Keys):
   `https://<region>.recall.ai/dashboard/developers/api-keys` with region one of `us-east-1`, `us-west-2`,
   `eu-central-1`, `ap-northeast-1`. Set `RECALL_API_KEY` and `RECALL_REGION` (the API base URL is
   `https://<RECALL_REGION>.recall.ai`; override with `RECALL_BASE_URL` only if Recall tells you to).
2. Create the **workspace verification secret** (Developers → API Keys & Secrets). It starts with `whsec_`; set it as
   `RECALL_WEBHOOK_SECRET`. Requests are then signed with `webhook-id` / `webhook-timestamp` / `webhook-signature`
   headers. Accounts created before 2025-12-15 may still sign Svix webhooks with a per-endpoint secret and `svix-*`
   headers — both header sets are verified; use that endpoint's `whsec_…` secret in that case.
3. In the Recall webhooks dashboard add the endpoint `https://<your host>/api/webhooks/recall` and subscribe to
   `bot.*` (status changes), `recording.*`, `transcript.*` and `participant_events.*` events.
4. Leave `RECALL_PROVIDER` unset: the key switches the bot on.
5. **Local development**: Recall must reach your machine. Use a static tunnel URL (e.g. an ngrok static domain:
   `ngrok http --url=<your-static-domain> 3000`), set `APP_URL`/`NEXT_PUBLIC_APP_URL` to it, and register
   `https://<your-static-domain>/api/webhooks/recall` as the webhook endpoint.

Notes:
- Bots are scheduled with `join_at` at least 10 minutes ahead where possible (guaranteed on time). Bots requested for a
  meeting that starts sooner come from Recall's ad-hoc pool and can fail with **HTTP 507** while the pool refills; the
  job retries automatically every ~30 s.
- Webhook deliveries are stored once per `webhook-id` (`webhook_events`), acknowledged immediately, and processed by a
  job, so Recall's retries are harmless.

## Google sign-in setup

1. Google Cloud Console → APIs & Services → OAuth consent screen: configure the app (external), add your domain.
2. Credentials → Create credentials → OAuth client ID → Web application.
3. Authorized JavaScript origin: `<APP_URL>`; authorized redirect URI: `<APP_URL>/api/auth/callback/google`
   (add `http://localhost:3000/api/auth/callback/google` for local development).
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (both or neither). The Google button only works when they are set.

## Email (Resend)

1. Add and verify your sending domain in Resend (SPF/DKIM DNS records).
2. Create an API key with sending access; set `RESEND_API_KEY` and `EMAIL_FROM` (e.g. `Debrief <no-reply@example.com>`;
   the domain must be the verified one).
3. `EMAIL_PROVIDER=resend` is the default once the key is set. With `EMAIL_PROVIDER=console`, emails are only logged
   (development) — keep `AUTH_REQUIRE_EMAIL_VERIFICATION=false` in that case or nobody can verify.

## Backups

- **Postgres**: `pg_dump --format=custom --no-owner "$DATABASE_URL" > debrief-$(date +%F).dump`; restore with
  `pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" debrief-YYYY-MM-DD.dump`. Managed providers' point-in-time
  recovery is preferred in production; test restores regularly.
- **PGlite** (local only): stop every process using it, then copy `<DATA_DIR>/pglite` (and `<DATA_DIR>/files`).
- **Files**: enable bucket versioning (S3/R2) and lifecycle rules for old versions; recordings stored by Recall follow
  Recall's retention, our copies follow the bucket's.

## Rotating secrets

| Secret | How | Effect |
|---|---|---|
| `BETTER_AUTH_SECRET` | set a new value, redeploy app (and worker) | all sessions are invalidated; everyone signs in again |
| `CRON_SECRET` | update in the host and in the scheduler (Vercel picks it up on redeploy) | old bearer stops working immediately |
| `RECALL_WEBHOOK_SECRET` | create a new secret in Recall, set `RECALL_WEBHOOK_SECRET=whsec_old,whsec_new`, deploy; after 24 h (Recall keeps the old one valid that long) remove the old one | no missed webhooks |
| `RECALL_API_KEY` | create a new key, deploy, revoke the old key | none |
| `OPENROUTER_API_KEY` | create a new key, deploy, delete the old key | none |
| `RESEND_API_KEY` | create a new key, deploy, revoke the old key | none |
| `S3_*` keys | create a new access key, deploy, delete the old key | existing presigned URLs signed with the old key stop working |

## End-to-end tests (Playwright)

```bash
npx playwright install chromium          # once; or use an installed Chrome with PW_CHANNEL=chrome
npm run test:e2e                         # build, seed a fresh database, start the app, run every spec
PW_CHANNEL=chrome npm run test:e2e       # installed Google Chrome instead of Playwright's Chromium
E2E_SKIP_BUILD=1 npm run test:e2e        # reuse the last `npm run build` (faster reruns)
npm run test:recorder                    # the class recorder extension, end to end (needs a build)
node tests/desktop/run.mjs …              # the real desktop app on Windows, see docs/desktop.md
npm run test:postgres                    # server tests through postgres.js, the driver production uses (run before a deploy)
npx playwright test tests/e2e/journeys-class.spec.ts --project=desktop   # one spec, one project
E2E_BASE_URL=http://localhost:3000 npx playwright test                   # against an app you started yourself
```

Each run starts its own production server (`npm run db:seed && npm start`) on a **free port** with a **fresh data
directory** in the OS temp folder (PGlite + local files), the fake AI and Recall providers, console email and the
sign-in rate limit off, so runs never share state, never collide with a dev server and need no external service.

Projects: `desktop` (Desktop Chrome) and `phone` (Pixel 7) run every `*.spec.ts` in parallel; `global` runs the
`*.global.spec.ts` specs afterwards, one at a time, because they flip platform-wide switches (a feature off for
everyone: the admin console changes and the feature matrix). `E2E_WORKERS` overrides the worker count (default 4,
2 in CI). Failures keep a trace and a screenshot in `test-results/` (`npx playwright show-trace <zip>`).

The fast half of the feature matrix and the authorization sweep are Vitest integration tests
(`tests/unit/feature-matrix.test.ts`, `tests/unit/security.test.ts`) and run with `npm run check`.

## Troubleshooting

- **"Invalid environment configuration"** on start: the message lists every problem (e.g. `BETTER_AUTH_SECRET: required
  in production`, `OPENROUTER_API_KEY: required in production (or set AI_PROVIDER=fake explicitly)`,
  `RECALL_WEBHOOK_SECRET: every secret must start with "whsec_"`, `STORAGE_PROVIDER=local-fs is for development only`,
  `CRON_SECRET: required in production`). Fix them in `.env.local` / the host's env and restart.
- **PGlite errors about the data directory being locked or in use**: two processes opened the same PGlite directory (e.g. `npm run
  dev` and `npm run db:seed`, or a worker). Stop one. Run a separate worker only with Postgres.
- **Recall returns 507** when creating a bot: the ad-hoc bot pool is momentarily empty; the job retries. Schedule bots
  ≥ 10 minutes ahead to avoid it.
- **Recall webhooks rejected with 401**: wrong or missing `RECALL_WEBHOOK_SECRET` (check the account's secret type: the
  workspace verification secret vs a legacy per-endpoint Svix secret), or the server clock is off (timestamps older
  than 5 minutes are rejected).
- **Uploads fail in the browser** with a CORS error: add the bucket CORS rule above with your app's origin.
- **Jobs never run** in production: no worker and no cron. Check `/api/cron/jobs` logs (401 = wrong `CRON_SECRET`) or
  start `npm run worker`.
- **Health**: `GET /api/health` returns database connectivity and the app version.
