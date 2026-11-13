# Plan 04 — Admin console (agent A)

`/admin/*`, platform admins only (`platformRole = 'admin'`). Uses `src/lib/usage`, `src/lib/billing`,
`src/lib/features`, `src/lib/ai`, `src/lib/audit`. Server code in `src/features/_admin/`.

## Screens
- **Overview** — KPIs with `InfoTip`s: active teachers (7d/30d), active students, classes recorded, recording hours,
  AI spend (USD) this month, projected monthly revenue (INR); trend charts; top features by usage; alerts
  (failed jobs, webhook failures, teachers over AI budget).
- **Features** — every feature: status `off / beta / on` (super toggle, confirm dialog explaining impact: "N teachers
  use this; their students lose …"), beta allow-list (teachers / workspaces), monthly price (INR), dependencies,
  adoption (teachers who selected it, % of eligible), usage last 30 days. Changes audited.
- **Pricing** — base platform fee, per-feature prices, preview of what a sample selection costs; revenue table by teacher.
- **AI models** — tiers × task kinds → OpenRouter model id (searchable list fetched from OpenRouter with prices
  and context length; cached), per-tier cost per 1M tokens shown; restrict which tiers are available; per-teacher monthly
  AI budget cap (soft warning + hard stop → `LIMIT_REACHED`). Test a model with a sample prompt.
- **Usage** — filterable by date range, institute, teacher: per-teacher table (students, active students, classes,
  recording minutes, AI tokens and cost by feature, features enabled, monthly price) → drill into a teacher: their
  students' activity (logins, quizzes taken, submissions, questions asked, attendance), feature usage timeline,
  AI usage by feature and model. CSV export.
- **Institutes** — list, create, owner, members, policy, suspend.
- **Teachers / Students / Users** — search, view workspaces, impersonate-free "view as" summary (read-only), suspend,
  reset password email, grant/revoke platform admin (with safeguards: can't remove the last admin).
- **Jobs and webhooks** — queue health, failed jobs with error, retry/cancel; recent Recall webhooks and outcomes.
- **Audit log** — who changed what, filterable.

## Rules
- Every page and action: `auth: 'admin'`. Every mutation audited.
- Aggregations run in SQL (no loading whole tables); paginate; indexes added to `ops.ts` as needed (coordinate:
  you may edit `src/db/schema/ops.ts` and `features.ts` for indexes/columns only, then `npm run db:generate`).
- Charts from the design system; every number has an `InfoTip` saying exactly what is counted.

## Tests
Feature status change cascades (teacher loses access, students lose student side, data kept, turning back on
restores); beta allow-list; price change affects teacher cost; last-admin protection; usage aggregation correctness
on seeded fixtures; CSV export.
