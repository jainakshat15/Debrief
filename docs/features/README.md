# Feature modules

Every capability beyond the core (accounts, workspaces, batches, invites, settings) is a **feature module** that can be
switched on and off end to end. This is how Debrief rolls features out slowly and charges teachers per feature.

## The three switches

1. **Platform (admin)** — `platform_features.status`: `off` → `beta` (only allow-listed teachers/workspaces) → `on`.
   Also holds the monthly price in INR. Turning a feature `off` here turns it off for everyone immediately.
2. **Institute (owner)** — `org_feature_policies`: an institute can restrict which platform features its teachers may
   use inside that institute. Personal workspaces have no policy (everything the platform allows).
3. **Teacher** — `teacher_features`: at sign-up (step "Choose your features") and later in Settings → Features, the
   teacher picks from the features the platform (and institute) allow. Their monthly price updates live.
   Their students get the student side of exactly these features.

A feature is **effective** for a teacher in a workspace when all three allow it and every feature in `dependsOn` is
effective too. Selecting a feature auto-selects its dependencies (with a note); deselecting a dependency warns and
deselects dependants.

## Catalog

Keys are fixed in `src/lib/features/keys.ts`. Prices are defaults the admin can change.

| Key                | Name                          | Depends on               | Teacher side                                                                                                        | Student side                                                        |
| ------------------ | ----------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `scheduling`       | Classes and calendar          | –                        | schedule classes with a meeting link, calendar (month/week/agenda), invites                                         | upcoming classes, calendar, join link                               |
| `syllabus`         | Syllabus with AI              | –                        | subject → chapter → topic tree, AI import from text/PDF, map classes and content to topics                          | topic tree on class pages                                           |
| `planner`          | Class planner                 | `scheduling`, `syllabus` | plan a chapter/term across dates, clash detection, schedule the plan                                                | –                                                                   |
| `recording`        | Recording bot                 | `scheduling`             | Recall.ai bot joins the class link (or record by link / upload), recording + transcript                             | watch recording                                                     |
| `attendance`       | Automatic attendance          | `recording`              | attendance from the bot's participant data, time in class, talk time, manual overrides                              | own attendance                                                      |
| `summaries`        | AI class summaries            | `recording`              | quick review (Let AI decide / Check AI's list / My own list), topic summaries, video with topic timeline            | summary, topic timeline, key moments                                |
| `class_qa`         | Questions on the recording    | `summaries`              | answer timestamped questions                                                                                        | ask about a moment in the recording                                 |
| `content_library`  | Content library               | –                        | notes, files, practice sets, flashcards; folders/topics; share to batches                                           | see shared content                                                  |
| `ai_content`       | AI-made content               | `content_library`        | generate quizzes, notes, flashcards, practice from a class or topic                                                 | –                                                                   |
| `quizzes`          | Quiz builder                  | `content_library`        | build timed quizzes (per-quiz / per-question timers), question types, auto-grading                                  | take quizzes, see results                                           |
| `difficulty`       | Difficulty levels             | `content_library`        | easy/medium/hard on questions, quizzes, practice, assignments; "balance difficulty"                                 | see level, score by difficulty                                      |
| `assignments`      | Assignments and grading       | –                        | create assignments, share to batches, track submissions, grade with feedback                                        | submit (text + files), see grades                                   |
| `messaging`        | Messages                      | –                        | 1:1 and batch conversations                                                                                         | message the teacher                                                 |
| `notifications`    | Notifications                 | –                        | in-app bell + email digests with one-click actions                                                                  | in-app + email                                                      |
| `dashboard`        | Teacher dashboard             | –                        | counters (work to grade, classes to review, waiting for your reply, students falling behind), today and next 7 days | –                                                                   |
| `student_insights` | Student profiles and insights | –                        | student profile, attendance + marks + weak topics, private notes, falling-behind flags                              | –                                                                   |
| `assistant`        | AI assistant                  | –                        | chat that answers, plans and takes actions (with confirmation) using tools from enabled features                    | –                                                                   |
| `student_portal`   | Student portal                | –                        | –                                                                                                                   | the `/learn` app itself; when off, students get email-only delivery |

## Contract every feature must follow

A feature folder `src/features/<key>/` contains:

- `manifest.ts` — exports `manifest` (a `FeatureManifest`): it spreads the feature's entry from
  `src/lib/features/catalog.ts` (key, name, description, category, `dependsOn`, default price, `teacherFacing`,
  `studentFacing`, `studentBenefit`) and adds lazy UI contributions: `nav.teacher` / `nav.student`, `classTabs`,
  `dashboardWidgets` (counters/panels), `studentHomeWidgets`, `settingsSections`, `classesHeaderActions` (buttons in
  the teacher classes page header), `calendarEvents` (extra events on the scheduling calendars), `assistantTools`,
  `fileAccess`.
  Registered in `src/features/registry.ts`; shells and pages read them with `getNav()` / `getContributions()`, which
  only return contributions of effective features. See `docs/platform-api.md#feature-registry-and-module-contract`.
- `seed.ts` — `seed: FeatureSeed`, the feature's demo data (called by `npm run db:seed` with the core world).
- `index.ts` — the public API other features may import (types and server functions only).
- `ui.ts` (optional) — the public UI entry: components other features or routes render. Never export components
  from `index.ts` (it is loaded by jobs, the worker and scripts outside Next.js).
- `server/` — services and queries. **Every exported server function receives a context and calls
  `requireFeature(ctx, '<key>')` (or is only reachable through `defineAction({ feature })`).**
- `actions.ts` — server actions via `defineAction({ feature: '<key>', ... })`.
- `components/` — UI built only from `@/components/ui` primitives and tokens.
- `jobs.ts` — jobs via `defineJob({ feature: '<key>', ... })`.
- `assistant.ts` — assistant tools (read tools + action tools that require confirmation).
- tests: unit tests for services, an integration test proving the feature is blocked when off.

Places a feature must be gated (checklist — reviewers verify each):

- [ ] nav items (teacher + student) come from the manifest and are filtered by the entitlement engine
- [ ] pages: `requireFeature` in the route's server component / layout (renders the "not turned on" state)
- [ ] server actions and route handlers: `feature` option on the wrapper
- [ ] jobs and webhook handlers: re-check before doing work (a job for a disabled feature completes as `skipped`)
- [ ] cross-feature UI (e.g. a quiz button on a class page) wrapped in `<FeatureGate feature="…">` or `isEnabled()`
- [ ] notifications and emails emitted with the feature key (suppressed when off)
- [ ] assistant tools registered via the manifest (only offered when on)
- [ ] dashboard counters/widgets contributed by the feature are gated
- [ ] AI calls pass `feature` for metering
- [ ] usage events tracked with `track(ctx, '<key>.<event>')`

Two always-on core modules have the same folder shape but are not switchable or priced: `src/features/_platform`
(profile, onboarding, batches, invites, institutes) and `src/features/_admin` (admin console). The engine treats them
as always on; their nav and contributions are always included.

## Adding a new feature

1. Add the key to `src/lib/features/keys.ts`, its entry to `src/lib/features/catalog.ts` and a row to the catalog above.
2. Create `src/features/<key>/manifest.ts` and register it in `src/features/registry.ts`.
3. Add a seed default to `platform_features` (status `off` — new features always start off).
4. Build server → actions → components → jobs → assistant tools, following the checklist.
5. Write `docs/features/<key>.md` (what it does, data, routes, jobs, gating points, tests).
