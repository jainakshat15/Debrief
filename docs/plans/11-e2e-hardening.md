# Plan 11 — End-to-end and hardening (agent Q)

- Seed parity with the prototype (BrightPath Academy, DSA Batch 7, JEE Physics, Northwind essay class, students like
  Sneha / Aarav / Rohan, classes in every state, quizzes with difficulty, assignments with submissions, messages,
  questions) via each feature's `seed.ts`.
- Playwright journeys (fake AI + fake Recall): admin rolls out a feature (off → beta → on) and prices it; teacher signs
  up, picks features, invites students; student joins; teacher schedules a class; fake Recall delivers webhooks →
  quick review → summary → student watches and asks a question → teacher answers; quiz build → share → student takes
  timed quiz → results with difficulty; assignment submit → grade; messages; notifications; assistant proposes and
  executes an action; institute owner restricts a feature.
- **Feature matrix test**: for each feature, turn it off at each level (platform, institute, teacher) and assert nav,
  pages, actions, routes, jobs, notifications, assistant tools and student side are all gone; turn it on and assert
  data is back.
- Phone-width (390px) and dark-theme screenshots of key pages; axe accessibility checks on key pages.
- Security pass: authz on every action/route (automated: enumerate actions and assert unauthenticated + other-tenant
  calls fail), rate limits on auth and AI routes, headers, CSRF (server actions origin check), file upload limits and
  content-type checks, webhook replay protection, secrets only server-side.
- Performance: N+1 checks on list pages, indexes, `loading.tsx` everywhere.
- Docs pass: every `docs/features/<key>.md` complete; README for humans; `docs/runbook.md` verified by actually
  running the steps that can run here.
