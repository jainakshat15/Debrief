# Debrief

Debrief turns live classes into learning. Teachers schedule classes and a Recall.ai bot records them; AI (through
OpenRouter) writes topic summaries, quizzes, notes and flashcards; students watch, practise, take timed quizzes,
submit work and ask questions about moments in the recording. An AI assistant answers, plans and takes actions
for the teacher, always after confirmation.

Every feature is a switchable module. The platform admin turns each one off, on for selected teachers (beta) or on
for everyone and sets its monthly price; an institute can narrow the list for its teachers; each teacher picks the
features they pay for, and their students get the student side of exactly those features.

## Quick start (no Docker, no keys)

Needs Node 26.

```bash
npm install
cp .env.example .env.local     # defaults run fully local: built-in Postgres (PGlite), fake AI and Recall, console email
npm run db:seed                # demo data
npm run dev                    # http://localhost:3000
```

Demo accounts (password `Debrief!2026`):

| Who | Email |
|---|---|
| Platform admin | `admin@debrief.local` |
| Institute owner + teacher (BrightPath Academy) | `priya.sharma@brightpath.example` |
| Institute teachers | `rahul.mehta@brightpath.example`, `fatima.shaikh@brightpath.example` |
| Independent teacher | `elena.brooks@example.com` |
| Students | `aarav.patel@student.example`, `sneha.iyer@student.example`, `kabir.singh@student.example`, `riya.desai@student.example` |

## Real services

Set these in `.env.local` (all documented in `.env.example`):

| Service | Variables | Without it |
|---|---|---|
| Postgres | `DATABASE_URL=postgres://…` | PGlite (in-process Postgres) |
| OpenRouter | `OPENROUTER_API_KEY` | fake AI (deterministic; the assistant uses an offline demo) |
| Recall.ai | `RECALL_API_KEY`, `RECALL_REGION`, `RECALL_WEBHOOK_SECRET` (needs a public URL for webhooks) | fake bot lifecycle |
| S3 / R2 / MinIO | `S3_*` | local files (dev only) |
| Resend | `RESEND_API_KEY`, `EMAIL_FROM` | emails printed to the console |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | email + password only |

Speech-to-text for **uploaded** recordings is not wired to a provider yet (Recall transcribes bot recordings only);
uploads fail with a clear message in production until a `Transcriber` is configured.

## Deploy

One codebase, three modes (step by step in [`docs/runbook.md`](docs/runbook.md)):

1. **Fully dockerised** — `docker compose -f docker/compose.yml up` (app, worker, Postgres, MinIO, Mailpit).
2. **Docker app + managed services** — the app and worker images from `docker/Dockerfile` with managed Postgres and S3/R2.
3. **Fully managed** — Vercel + managed Postgres + R2/S3; background jobs run from Vercel Cron (`/api/cron/jobs`).

## Checks

```bash
npm run check                      # typecheck + lint + unit/integration tests (PGlite, fake providers)
npm run build                      # production build
PW_CHANNEL=chrome npm run test:e2e # Playwright end to end (or `npx playwright install chromium` first)
```

## For contributors and coding agents

Start with [`AGENTS.md`](AGENTS.md). The contracts:

- [`docs/architecture.md`](docs/architecture.md) — stack, layout, layering, errors, data model
- [`docs/features/README.md`](docs/features/README.md) — the feature-module contract and gating checklist; one doc per feature
- [`docs/platform-api.md`](docs/platform-api.md) — the platform APIs (actions, routes, jobs, context, features, AI, Recall, storage)
- [`docs/design-system.md`](docs/design-system.md) — tokens, themes and components
- [`docs/conventions.md`](docs/conventions.md) — code, errors, copy, tests, git
- [`docs/desktop.md`](docs/desktop.md) — the Windows, Mac and Linux app: how it works and how to release it
- [`docs/parity.md`](docs/parity.md) — screen-by-screen comparison with the original prototype
- [`docs/review/`](docs/review/) — security and correctness review with fix status
- [`docs/plans/`](docs/plans/) — how it was built, and [`status.md`](docs/plans/status.md) for open items
