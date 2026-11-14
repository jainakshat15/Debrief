# Master plan: prototype → production app

Goal: turn the clickable prototype (`../prototype`) into a production-grade Next.js app where every feature is a
switchable, priced module, with real AI (OpenRouter, tiered models), a real meeting bot (Recall.ai), institutes,
and a platform admin console with usage analytics.

## Decisions (from the product owner, 2026-11-14)

| Topic | Decision |
|---|---|
| Database | Postgres + Drizzle; PGlite for tests and zero-setup dev |
| AI | Real, all calls via OpenRouter; teacher picks a model tier (economy / standard / premium); admin maps tiers to models |
| Meeting bot | Real Recall.ai bot (plus record-by-link and upload) |
| Auth | Better Auth: email + password and Google |
| Billing | Pricing engine only (per-feature monthly price, live cost for teachers, revenue view for admin); payment provider later |
| Tenancy | Admin → Institute → Teacher → Student. Teachers and students need not belong to an institute (personal workspace); can join any number of institutes later; a student is always at least in their teacher's workspace |
| Students | Batch invite link or email invite, then their own login |
| Files / email | S3-compatible storage; Resend for email (console in dev) |
| Deployment | All three: fully dockerised, docker app + managed services, fully managed (Vercel) |

## Phases

Each phase ends with `npm run check` green and a merge into `main`. Agents work in separate git worktrees and own
disjoint folders, so they can run in parallel. Shared files (`src/db/schema.ts`, `src/features/registry.ts`,
`src/lib/features/keys.ts`) are created complete in phase 1 so later phases never need to edit them concurrently.

### Phase 1 — Foundation (parallel)

| Plan | Owner | Owns |
|---|---|---|
| `01-platform-core.md` | agent F1 | `src/lib/**` (except `lib/features/client`), `src/db/**`, `src/features/registry.ts` + every `src/features/*/manifest.ts` stub, `src/app/api/**`, `src/worker`, `scripts/`, `docker/`, config files, `.env.example`, test infra |
| `02-design-system.md` | agent F2 | `src/components/**`, `src/app/globals.css`, `src/app/dev/ui` (component gallery), `docs/design-system.md` |

### Phase 2 — Platform UI + features (parallel, after phase 1 merges)

| Plan | Owner | Features / areas |
|---|---|---|
| `03-platform-ui.md` | agent P | auth pages, invite flow, teacher onboarding (incl. **Choose your features** with live price + AI tier), workspace switcher, settings (profile, features, AI tier), institute console, root layouts for `/teach` `/learn` `/admin` `/institute` |
| `04-admin-console.md` | agent A | `/admin`: feature super toggles + rollout + prices, AI tier → model mapping, institutes, teachers, students, **usage dashboard** (per teacher and their students: active users, classes, recordings minutes, AI tokens/cost, feature usage), revenue view, audit log |
| `05-classes.md` | agent C | `scheduling`, `syllabus`, `planner` |
| `06-recording.md` | agent R | `recording` (Recall.ai), `attendance`, `summaries`, `class_qa` |
| `07-content.md` | agent K | `content_library`, `ai_content`, `quizzes`, `difficulty` |
| `08-work-and-people.md` | agent W | `assignments`, `student_insights`, `dashboard` |
| `09-communication.md` | agent M | `messaging`, `notifications`, `student_portal` home |

### Phase 3 — Assistant + integration

| Plan | Owner | Scope |
|---|---|---|
| `10-assistant.md` | agent AI | `assistant`: streaming chat, tool registry built from enabled features' manifests, confirm-before-act, planning |
| `11-e2e-hardening.md` | agent Q | seed data parity with the prototype, Playwright journeys across all roles, feature on/off matrix tests, a11y and phone-width checks, docs pass |

### Phase 4 — Review

Independent code review (correctness, security, tenancy, gating checklist), fixes, final verification of all three
deployment modes' build steps.

## Definition of done (every phase)

- `npm run check` passes (typecheck, lint, unit + integration tests).
- `npm run build` passes.
- New behaviour has tests, including "blocked when the feature is off" and "other tenant can't see it".
- Feature doc `docs/features/<key>.md` written/updated; gating checklist ticked.
- No TODOs left without an issue note in `docs/plans/backlog.md`.

## Parity requirement (product owner, 2026-11-14)

"Finish this end to end with every feature like the prototype and UI matching the prototype. Verify everything end to
end and make this repo production ready." Every phase-2/3 agent compares its screens with the prototype at 1440px and
390px and records a parity checklist in its `docs/features/<key>.md`. Phase 3 adds a prototype-parity audit across all
screens (`docs/parity.md`).
