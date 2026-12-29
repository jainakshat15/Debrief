# Conventions

## Code

- TypeScript strict. No `any` (use `unknown` and narrow). No non-null `!` except right after a check that TS can't see.
- Named exports only (Next.js route files excepted). One component per file in `components/`; file names `kebab-case.tsx`.
- Server-only modules start with `import 'server-only'`. Client components start with `'use client'` and stay small:
  push data fetching to Server Components.
- Validate every external input with zod: action inputs, route params and bodies, search params, webhook payloads,
  env vars (`lib/env.ts`), AI structured output.
- Database access only through Drizzle in `server/` folders, always scoped by `orgId` (and by teacher/student
  ownership where it applies). Multi-step writes use `withTransaction()`.
- Dates: store `timestamptz` (UTC). Format for display with `lib/dates.ts` in the viewer's time zone
  (`user.timeZone`, default `Asia/Kolkata`). Money: integer paise; format with `lib/money.ts`.
- Ids: `newId('cls')` → `cls_…` (see `lib/ids.ts`).
- No magic strings for feature keys, roles, statuses: import the constants/types.
- Prefer small pure functions with tests over clever abstractions. Delete dead code.

## Errors

- Throw `AppError` for expected failures (`notFound('Class')`, `forbidden()`, `featureDisabled('quizzes')`,
  `validation(fieldErrors)`, `conflict(msg)`, `external('recall', cause)`).
- Never swallow errors. Never `console.log` — use `logger`.
- Every page segment that loads data has `loading.tsx` (skeleton) and inherits an `error.tsx` boundary.
- Every list has an empty state that says what to do next. Every form shows field errors inline and a toast on
  success or failure.

## UI and copy

- Use only `@/components/ui` primitives and design tokens (`bg-surface`, `text-ink-2`, `border-line`, …). Never raw
  colours or hex values in features; everything must work in every theme, light and dark, and at 360px width.
- Plain words a teacher would use: "Batch" (never group/cohort/tag in UI), "Class", "Work to grade",
  "Classes to review", "Waiting for your reply", "Students falling behind".
- Buttons say exactly what happens ("Schedule class", "Share with DSA Batch 7"). Toasts confirm ("Quiz saved").
- Anything not self-explanatory gets an `InfoTip` (the (i) icon) explaining what is counted and what to do.
- No `alert/confirm/prompt`; use `ConfirmDialog`.
- Accessibility: every control has a label, focus is visible, dialogs trap focus, colour is never the only signal.

## Tests

- `npm run test` — Vitest. Services get unit tests; each feature gets an integration test on PGlite that proves:
  happy path works, cross-tenant access is denied, and the feature is blocked when switched off.
- `npm run test:e2e` — Playwright against a seeded app with `AI_PROVIDER=fake` and `RECALL_PROVIDER=fake`.
- `npm run test:recorder` — the real Chrome extension against a production build and a stand-in for Google.
- `npm run check` — typecheck + lint + unit tests. Must pass before every commit.

## Git

- Small commits with imperative subjects (`Add quiz timer settings`). Never commit secrets or `.env*` (except `.env.example`).
- Migrations: change `src/db/schema/*`, run `npm run db:generate`, commit the generated SQL with the schema change.
