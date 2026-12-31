# Admin console (`_admin`)

The platform admin's console at `/admin`. Always on (core module), platform admins only (`users.platform_role =
'admin'`). Signed-out visitors are redirected to `/sign-in?next=…`; anyone else gets a real 404 so the console's
existence isn't revealed. Every action is `defineAction({ auth: 'admin' })` and every change is written to `audit_log`
in the same transaction.

## Screens

| Route                          | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/admin`                       | KPIs (active teachers/students 7 d and 30 d with delta, classes recorded, recording hours, AI spend this month, projected monthly revenue), daily active people, AI spend per day, top features, alerts (dead/failed/overdue jobs, failed webhooks, teachers over or near their AI budget)                                                                                                                                                                                           |
| `/admin/features`              | Every feature by category: super toggle **Off / Beta / On** with an impact preview in the confirm dialog ("N teachers use this and will lose it… their students lose …; features that depend on it go dark too; data is kept"), beta allow-list sheet (teachers + workspaces, with its own impact preview), price editor, admin note, dependencies, adoption (active teachers who selected it / all active teachers), usage events in 30 days                                        |
| `/admin/pricing`               | Revenue KPIs, per-feature prices (bulk edit with "monthly impact" = price delta × adopters), base fee and GST, "Try a selection" (same pricing engine teachers see), revenue by teacher (search, paginated)                                                                                                                                                                                                                                                                          |
| `/admin/ai`                    | Cost per 1M tokens per tier × task kind, OpenRouter model catalogue (built-in list, or live list loaded on demand; cached 1 h, stale list kept on failure), tier editor (name, description, model per `chat` / `generate` / `long_context`, searchable), "Available" switch per tier (at least one stays on), "Test" a model with a prompt (through `@/lib/ai`, metered as feature `platform`), monthly AI budget (default cap + warn %), per-teacher caps, spend by feature / model |
| `/admin/usage`                 | Filters (date range presets or custom, institute, teacher search) in the URL; totals; per-teacher table (students, active students, classes, recorded, recording minutes, AI cost + tokens, monthly price + features, last active) with server-side sorting and pagination; AI cost by feature and by model; feature adoption; **Export CSV**                                                                                                                                        |
| `/admin/usage/[teacherId]`     | Drill-down: KPIs, feature use over time (top 4 features per day), account summary (workspaces, tier, AI budget, features), every student in their batches with sign-ins, classes attended + minutes, quizzes, submissions, questions, last active (paginated), AI by feature and by model, students CSV                                                                                                                                                                              |
| `/admin/usage/export`          | `GET` CSV (route handler, `auth: 'admin'`). Same filters as the page; `teacher=usr_…` exports that teacher's students. Up to 20 000 rows, fetched in pages of 500; cells are RFC 4180-quoted and formula-neutralised                                                                                                                                                                                                                                                                 |
| `/admin/institutes`            | Institutes with owner and counts, create (name + an existing owner's email), detail: staff, feature policy switches (`org_feature_policies`), suspend / reactivate                                                                                                                                                                                                                                                                                                                   |
| `/admin/users` (+ `/[userId]`) | Everyone, filter by role (teachers, students, admins, suspended) and search; read-only "view as" summary (workspaces, batches as a student, features, monthly price, AI this month, recent activity); send password reset, make / remove admin, suspend / restore                                                                                                                                                                                                                    |
| `/admin/jobs`                  | Queue health (queued, running, overdue, failures 24 h, gave up), failed jobs with the error, retry / cancel, jobs by type, recent Recall webhooks with outcome                                                                                                                                                                                                                                                                                                                       |
| `/admin/audit`                 | Audit log filtered by area, actor, target type and date                                                                                                                                                                                                                                                                                                                                                                                                                              |

Every number has an `InfoTip` saying exactly what is counted. Charts are the design-system charts (each with
"Show as table").

## Definitions (what the numbers count)

- **Active teacher** (people lists, revenue): an active `teacher` membership in any workspace and a non-suspended
  account. **Active** in a time range (KPIs, usage): has at least one `usage_events` row in the range.
- **Students of a teacher**: distinct roster students actively enrolled in batches the teacher teaches
  (`batch_teachers`). Totals across teachers add up per teacher (a student taught by two teachers counts twice).
- **Classes**: `classes` rows starting in the range, not cancelled. **Recorded classes / minutes**: `recording.completed`
  usage events and their `quantity`.
- **AI cost / tokens**: `ai_usage` rows (cost is OpenRouter's `usage.cost`, stored in micro-USD) attributed to the
  teacher (`teacher_id`).
- **Monthly price / projected revenue**: base fee + prices of selected features whose platform status isn't `off`, +
  tax. No payments are collected yet.
- **Sign-ins**: `sessions` created in the range.
- Day buckets and "this month" use `Asia/Kolkata`.

## Usage-event contract

The dashboard reads `usage_events`. Features should emit (via `track(ctx, name, props, { orgId, teacherId, quantity })`):

| Event                       | Emitted by                                                                                    | Quantity         |
| --------------------------- | --------------------------------------------------------------------------------------------- | ---------------- |
| `recording.completed`       | recording (when a recording is done), attributed to the class teacher                         | recorded minutes |
| `attendance.present`        | attendance, once per present student per class (`role: student`, `teacherId` = class teacher) | minutes in class |
| `quizzes.attempt_submitted` | quizzes (student)                                                                             | 1                |
| `assignments.submitted`     | assignments (student)                                                                         | 1                |
| `class_qa.question_asked`   | class_qa (student)                                                                            | 1                |

Any other `<feature>.<verb>` event counts towards activity, adoption and the feature timeline. The names live in
`src/features/_admin/constants.ts` (`USAGE_EVENTS`).

## Data

- `pricing_settings` gained `ai_budget_micro_usd` (default cap per teacher, 0 = none), `ai_budget_warn_pct` and
  `ai_budget_overrides` (`{ userId: microUsd }`, 0 = no cap for that teacher). Migration `drizzle/0001_admin_console.sql`.
- Indexes for the console: `usage_events (event, created_at)`, `usage_events (teacher_id, event, created_at)`,
  `ai_usage (model, created_at)`, `jobs (status, updated_at)`, `audit_log (action, created_at)`,
  `audit_log (actor_id, created_at)`, `webhook_events (status, received_at)`.
- All aggregations run in SQL (CTEs and window functions); lists are paginated (25 per page).

## Public API (`index.ts`)

`checkAiBudget(teacherId)` → `{ state: 'no_cap' | 'ok' | 'warning' | 'over', spentMicroUsd, capMicroUsd }` and
`assertWithinAiBudget(teacherId)` (throws `LIMIT_REACHED` when over the cap; fails open if the lookup itself fails),
`USAGE_EVENTS`.

## Seed

`src/features/_admin/seed.ts` (deterministic): 60 days of usage events for the four seeded teachers and their students
with accounts, ~300 metered AI calls across tiers/models/features, AI budget ($25 default, Priya $150, Elena $0.25 or a bit above what she has spent, so
she shows "close to cap"), the AI assistant in **beta** for BrightPath Academy and Elena, one job waiting to retry, one
that gave up, one failed webhook and two audit entries.

## Tests

- `src/features/_admin/admin.test.ts` (PGlite): status change cascades (teacher and dependants lose it, students lose
  the student side, data kept, turning on restores), beta allow-list by teacher and workspace with impact counts,
  non-admin and signed-out callers get `NOT_FOUND`/denied, price change changes the teacher's cost and revenue,
  last-admin protection (revoke and suspend), suspension signs out, usage aggregation on fixtures (students, active
  students, classes, recordings, AI, monthly price, student activity), CSV export and escaping, tier availability
  safeguard, budget warning / hard stop / overrides, model list parsing and graceful fallback, job retry/cancel.
- `tests/e2e/admin-console.spec.ts`: access (redirect / 404), overview, usage drill-down + CSV, every page without
  horizontal scroll (desktop and phone), super toggle with impact preview (off → on, audited), pricing preview, model
  test.

## Platform requests

1. **AI budget hard stop in the gateway.** `lib/ai` has no pre-call hook, so the cap is enforced only where callers
   use `assertWithinAiBudget`. Request: `setAiPreCallGuard(fn)` in `src/lib/ai/gateway.ts` (called with the caller
   before every provider call; registered from `src/features/_admin` at startup), or move the budget check into lib.
2. **Model catalogue in `lib/ai`.** The OpenRouter `/models` fetch lives in `src/features/_admin/server/models.ts`;
   it could move to `lib/ai` if other modules need it.
3. **Recording/attendance events.** Agents R should emit `recording.completed` (minutes) and `attendance.present`
   (minutes) as in the contract above, and platform sign-in could emit `platform.signed_in`.
4. A dedicated `ai_budgets` table (instead of the JSON overrides column) if per-teacher caps grow beyond a few hundred.
