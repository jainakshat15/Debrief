# Platform UI (`_platform`, always on)

The screens that hold Debrief together: public pages, sign-in/up, invites, teacher onboarding with the feature
picker, settings, batches and invites, the institute console, and the `/teach` and `/learn` shells every feature page
renders inside. Not switchable and not priced. Code: `src/features/_platform/**`.

## Routes

| Route                                                                         | What                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/` (`(public)/page.tsx`)                                                     | Landing: what Debrief does, start as a teacher, "I have an invite", sign in                                                                                                                                                                                        |
| `/features` | Public feature list, without prices: every feature the platform has switched **on**, plus the AI features that are off, marked "With your own AI". `/pricing` redirects here |
| `/privacy` | Privacy policy of the website and the class recorder (linked from Google's consent screen and the Chrome Web Store) |
| `/sign-in`, `/sign-up`                                                        | Email + password (Better Auth); Google button only when `GOOGLE_CLIENT_ID/SECRET` are set. Sign-up asks "I teach" / "I’m a student" (locked when coming from an invite)                                                                                            |
| `/verify-email`, `/forgot-password`, `/reset-password`                        | Email confirmation (resend), reset flow with expired-link state                                                                                                                                                                                                    |
| `/continue`                                                                   | After sign-in: teacher → `/teach` (or onboarding), student → `/learn`, institute admin → console, platform admin → `/admin`                                                                                                                                        |
| `/sign-out`                                                                   | Ends the session, then `/sign-in` (the shells' "Sign out")                                                                                                                                                                                                         |
| `/invite/[token]`                                                             | Batch invite (student) or institute invite (teacher/admin): who invited, workspace, batch; sign up / sign in / accept; states for not found, expired, cancelled, used, wrong email, already in, teacher of that batch                                              |
| `/teach/onboarding`                                                           | 5-step setup (resumable; `?redo=1` from Settings): About you → Choose your features (live monthly price, dependency auto-select, institute policy) → AI quality → First batch + invites (link, emails, CSV) → Finish (hand-off to Syllabus when on)                |
| `/teach/settings?section=`                                                    | Tabs from `settingsSections` contributions: Profile, Features, AI (a model on the computer; own key is hidden, see `docs/ai.md`), Desktop app, AI context (only with an AI feature on), Workspaces, Account (appearance, sign-in, danger zone) + feature sections (e.g. Notifications)                                                                              |
| `/teach/batches`, `/teach/batches/[batchId]`                                  | Batch cards (Whole classes / Groups, joined progress, archived); detail with roster, invite link + join code (copy, regenerate with expiry), email invites, CSV import with a report, pending invites (send again / cancel), remove student, edit, archive/restore |
| `/learn/join`                                                                 | Type a join code (`ABCD-EFGH-JKMN`) or paste a link                                                                                                                                                                                                                |
| `/learn/settings`                                                             | Account (name, time zone), appearance, your batches, password                                                                                                                                                                                                      |
| `/institute`, `/institute/new`                                                | Your institutes; create one (you become owner, optionally also teach there)                                                                                                                                                                                        |
| `/institute/[orgSlug]` (+ `/teachers`, `/students`, `/features`, `/settings`) | Console: overview stats, teachers and admins (invite, make/remove admin, remove), students (read-only, across batches), **feature policy** (allow/block per platform feature), details + branding (colour with light/dark preview, logo upload)                    |
| `not-found.tsx`, `error.tsx`, `global-error.tsx`                              | Global states                                                                                                                                                                                                                                                      |

## Shells

- `teach/layout.tsx` → `TeacherShell`: signed-in check; until onboarding is done every `/teach/*` path goes to
  `/teach/onboarding` (rendered without the shell). Nav = `getNav('teacher', ctx.features)`; workspace switcher
  (personal + institutes, `switchWorkspaceAction`, which also saves `teacher_profiles.lastActiveOrgId` so the next
  session without the cookie opens the last-used workspace; the demo seed opens Priya, Rahul and Fatima in
  BrightPath); notification bell / assistant launcher only when `notifications` /
  `assistant` are effective; extension and app downloads at the bottom when `recording` is on; role switch and institute console links in
  the user menu.
- `learn/layout.tsx` → `StudentShell`: nav from the union of the student's teachers' student-side features. Without a
  batch → "You’re not in a batch yet" (join); when every teacher has `student_portal` off → "Your teacher shares by
  email". `/learn/settings` and `/learn/join` always work.
- `institute/[orgSlug]/layout.tsx` → `InstituteShell`: owners/admins (and platform admins); everyone else gets 404.
  The institute’s brand colour is applied through the workspace brand.
- **Nav icons**: manifests name lucide icons in PascalCase (`'CalendarDays'`); `toShellNav` passes them through and
  the shell resolves them with `NAV_ICONS` (`components/shell/nav-icons.ts`, only the icons nav uses).
  `shell/nav.test.ts` fails when a manifest names an icon that isn't there.
- **Viewer locale**: both shells mount `ViewerLocaleProvider` with the viewer's time zone, so date components render
  the same on the server and in the browser.
- **Route guard**: `route-features.ts` maps a path to its feature from the manifests' nav hrefs plus the route ownership
  table (`/teach/grading` → assignments, `/learn/marks` → assignments, …). The shells render `FeatureOffState` when the
  feature is off (teachers get "Open feature settings" when they can turn it on). Pages must still check on the server.
- **Slots** (`shell/slots.tsx`): `NotificationsSlot` (bell + latest five notifications by default) and `AssistantSlot`
  (launcher with a placeholder). Features plug their panels in by setting `SHELL_SLOTS.notificationsPanel` /
  `assistantPanel` to a lazy import (one line, at merge). Components get `{ userId, orgId, audience }`.

## Data and services

No new tables. Uses `organizations`, `memberships`, `invites`, `teacher_profiles` (incl. `onboardingDraft`,
`onboardedAt`), `teacher_features`, `org_feature_policies`, `batches`, `batch_teachers`, `students`, `enrollments`,
`files` (logo). Services in `server/`: `account.ts` (profile, onboarding progress, feature selection with audit +
usage, AI tier), `batches.ts`, `invites.ts` (link/email/CSV invites, lookup, accept, institute invites),
`institutes.ts` (create, overview, members, policy, settings, branding), `tokens.ts`.

**Invite tokens** are 12 Crockford base32 chars derived as `HMAC(BETTER_AUTH_SECRET, invite id)`; only a SHA-256 hash is
stored. The batch link can be shown again at any time without storing the token; rotating the secret invalidates open
invites (regenerate). The same string is the student's join code. Link invites: unlimited uses, 14 days by default
(1–90 when regenerated). Email invites: one use, 14 days, only for that email, sent via `platform.send_email` jobs.

**Feature selection** is validated with `validateTeacherSelection` against the active workspace (platform + institute);
dependencies are added. Features blocked only by the current institute's policy stay selected (they still work in the
personal workspace). Turning features off asks for confirmation; data is kept.

## Actions (`actions/*.ts`, all `defineAction`)

`switchWorkspaceAction`, `saveProfileAction`, `saveFeaturesAction`, `saveAiTierAction`, `onboardingBatchAction`,
`skipOnboardingStepAction`, `completeOnboardingAction`, `createInstituteAction`, `leaveInstituteAction`,
`saveAccountAction`, `resolveJoinCodeAction`; batches: `createBatchAction`, `updateBatchAction`, `archiveBatchAction`,
`removeStudentAction`, `regenerateLinkAction`, `emailInvitesAction`, `importCsvAction`, `revokeInviteAction`,
`resendInviteAction`; institute (`auth: 'institute-admin'`): `inviteMembersAction`, `revokeMemberInviteAction`,
`setMemberAdminAction`, `removeMemberAction`, `setPolicyAction`, `saveInstituteSettingsAction`, `saveBrandingAction`;
`acceptInviteAction`.

## Contribution points used

`nav.teacher` (Batches, Settings), `nav.student` (Settings), `nav.institute` (Overview, Teachers, Students, Features,
Settings), `settingsSections` (profile, features, ai, workspaces, account), `fileAccess` (institute logos readable by
members).

## Tests

- `server/platform.test.ts` (PGlite): onboarding persists profile + selection with dependencies; platform-off features
  rejected; batch create / email / CSV / remove; cross-tenant NOT_FOUND; link invite accept (once, already in, teacher
  of the batch refused, regenerate revokes, expired, not found); email invite only for its email and only once;
  institute policy narrows the teacher's available set (personal unaffected, selection kept); institute invite →
  teacher; workspace switch validates membership; portal off for students.
- `csv.test.ts`: CSV parsing and route → feature mapping.
- E2E: `tests/e2e/platform-onboarding.spec.ts` (sign-up → onboarding → invite → student joins; invalid invite; sign-in
  errors), `tests/e2e/platform-institute.spec.ts` (owner blocks a feature → picker shows it locked; non-admins get 404).

## Prototype parity

| Prototype screen                                                                                                          | Route                                   | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin.html` onboarding gate (About you, subjects, exams, rail with steps, "Step 1 of N", Back / Skip for now / Continue) | `/teach/onboarding`                     | Done for About you (name, role, institution type, boards/exams + "Anything else?", subjects with suggestions), batches, review/finish. Prototype steps "Chapters and topics", "How you teach", "Institution context", "Recorder", "Theme" belong to syllabus / AI context / recording / branding: the finish step hands off to Syllabus; theme is in the institute console. Gap: AI-drafted outline and teaching-context paragraph (owned by syllabus/assistant features) |
| New in plan: "Choose your features" + AI quality                                                                          | `/teach/onboarding` steps 2–3, Settings | Done                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Teacher shell (client card, nav with counts, downloads at the bottom, role switch, theme)                                 | `/teach/*` layout                       | Done (counts come from features via nav badges later)                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Student shell (client card "Student portal", nav)                                                                         | `/learn/*` layout                       | Done; the per-class list under nav is owned by the classes feature                                                                                                                                                                                                                                                                                                                                                                                                        |
| Profile page (avatar header, Edit details, Redo setup, tabs)                                                              | `/teach/settings`                       | Done: header with Redo setup and tabs; curriculum/context/usage tabs belong to syllabus/assistant/admin features                                                                                                                                                                                                                                                                                                                                                          |
| Students page batch cards, New batch modal (Whole class / Group with InfoTip), edit/delete batch                          | `/teach/batches`, batch detail          | Done (archive instead of delete so work is kept); the student list with bulk add/remove is `/teach/students` (agent W)                                                                                                                                                                                                                                                                                                                                                    |
| Import from CSV with preview                                                                                              | Batch detail → From a CSV file          | Done with a validation report after import (skipped rows with line numbers)                                                                                                                                                                                                                                                                                                                                                                                               |

## Launch settings: no prices, AI after setup

- `SHOW_PRICES` (`src/lib/billing/pricing.ts`) is `false`: teachers and visitors see no prices. The admin console keeps
  them. Set it to `true` to bring back the price in the picker, the live total and the base fee.
- `needsOwnAi` (`src/lib/features/catalog.ts`): an AI feature that is off or in beta shows as a locked "Needs AI"
  card in the picker and on `/features`. This is the one exception to "off leaves no visible trace"; nothing of the
  feature works. Turn it on in Admin → Features and the lock disappears.
- Without an AI feature on, a teacher sees no AI step, setting, hint or statistic (`aiHelpersOn`).
