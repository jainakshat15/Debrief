# Plan 03 — Platform UI (agent P)

The screens that hold everything together. Uses the platform APIs (`docs/platform-api.md`) and the design system
(`docs/design-system.md`). Prototype references: `../prototype/src/teacher/15-onboarding.js`, `80-profile.js`,
`00-shell.js`, `student/00-shell.js`, `core/64-profile-data.js`.

## Routes and screens
- `(public)/page.tsx` — landing: what Debrief does, sign in / get started (as teacher or with an invite).
- `(public)/pricing` — public feature price list from the pricing engine (only platform-enabled features).
- `(auth)/sign-in`, `sign-up` (choose "I teach" / "I'm a student" — students normally arrive via invite),
  `verify-email`, `forgot-password`, `reset-password`, Google button when configured.
- `(auth)/invite/[token]` — batch invite (student) and institute invite (teacher/admin): shows who invited, the
  workspace and batch, sign in or sign up, then accept. Handles expired/used/revoked tokens with clear states.
- Root layouts with `AppShell` for `/teach`, `/learn`, `/institute/[orgSlug]`, `/admin` — nav built from the feature
  registry filtered by the viewer's effective features; workspace switcher (teachers); notification bell slot and
  assistant launcher slot (render only if those features are on — the features fill them later via exported components);
  role switch when a person is both teacher and student.
- Teacher onboarding `/teach/onboarding` (stepper, resumable): 1) profile (name, subjects, time zone),
  2) **Choose your features** — cards grouped by category from platform-enabled (and institute-allowed) features,
  each with description, what students get, price/month, dependency auto-select with a note, running monthly total,
  3) **AI quality** — pick a model tier (economy/standard/premium) with plain explanation and cost hint,
  4) first batch + invite students (link + email list + CSV import), 5) syllabus quick start if `syllabus` selected
  (hand-off to the syllabus feature's component if available, else skip). Teachers can't use `/teach` until done.
- Teacher settings `/teach/settings`: Profile, **Features** (same picker; shows effect on students; confirm when turning
  off a feature that has data — data is kept), AI tier, Workspaces (personal + institutes; leave; accept invites),
  Notifications preferences (if `notifications`), Danger zone.
- Batches and students (core): `/teach/batches` list/create/edit/archive, batch detail with roster, invite link
  (copy, regenerate, expiry), email invites, CSV import with validation report, remove student.
- Student app `/learn`: shell + account settings + "Join with a code/link"; feature pages come from feature agents.
  If `student_portal` is off for all of a student's teachers, show an explanatory page.
- Institute console `/institute/[orgSlug]`: overview, teachers (invite, roles, remove), students (read-only list
  across batches), **feature policy** (which platform features teachers here may use), branding (name, logo upload,
  accent colour → brand theme applied to the workspace), settings.
- Create institute flow (any teacher can create one and becomes owner) and join-institute via invite.
- Global states: `not-found.tsx`, `error.tsx`, `global-error.tsx`, `loading.tsx` skeletons, `FeatureOffState`.

## Server pieces (inside `src/features/_platform/` — a non-switchable module for core screens)
Services + actions for profile, onboarding progress, feature selection (`validateSelection`, persist, audit,
track), AI tier, batches/enrollments/invites (create, accept, revoke, CSV import), institute membership and policy,
branding. All via `defineAction`, scoped and tested.

## Tests
Integration: sign-up → onboarding → selection persisted with dependencies; invite accept (valid/expired/used,
already a member, wrong role); institute policy narrows teacher choices; switching workspace validates membership.
Playwright: teacher sign-up and onboarding; student joins via invite link; institute owner restricts a feature and the
teacher's picker reflects it.
