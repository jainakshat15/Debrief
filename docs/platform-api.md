# Platform API (phase 1 — platform core)

The public surface of `src/lib/**`, `src/db/**` and the feature registry that every feature module builds on.
Signatures are abridged (options objects list their fields). Server modules start with `import 'server-only'`;
client code may only import the files marked **isomorphic** or **client**.

Contents: [Wrappers](#wrappers) · [Context](#context-and-tenancy) · [Features](#features) · [Registry](#feature-registry-and-module-contract)
· [Jobs](#jobs) · [AI](#ai) · [Recall](#recallai) · [Storage](#storage) · [Email](#email) · [Notifications](#notifications)
· [Usage](#usage) · [Audit](#audit) · [Billing](#billing) · [Database](#database) · [Errors & utilities](#errors-results-and-utilities)
· [Testing](#testing) · [API routes](#api-routes) · [Decisions](#decisions)

---

## Wrappers

### `defineAction` — `@/lib/actions`

```ts
defineAction<S extends ZodType, O, A extends AuthKind>({
  name: string;                          // "scheduling.createClass" (logs)
  auth: 'public' | 'user' | 'teacher' | 'student' | 'admin' | 'institute-admin';
  feature?: FeatureKey;
  input: S;
  handler: (input: z.output<S>, ctx: AuthContextFor<A>, meta: { requestId; log }) => Promise<O>;
}): (input: z.input<S> | FormData) => Promise<ActionResult<O>>
```

Pipeline: session → role → feature → zod → handler → `ActionResult`. Auth runs before validation errors are
reported. Never throws to the client except Next `redirect()`/`notFound()`. `ctx` per auth kind:
`public` → `{ kind, viewer | null }`, `user` → `{ kind, viewer, userId }`, `teacher` → `TeacherContext`,
`student` → `StudentContext`, `admin` → `AdminContext`, `institute-admin` → `InstituteContext` (the input **must**
contain `orgId`). Feature check: teacher = effective in the active workspace; student = in the union of their
teachers' student-side features (**re-check per resource with `requireStudentFeature`**); other kinds = platform
switch only. Also exported: `formDataToObject(form)`, `noInput`.

### `useAction` — `@/lib/actions/use-action` (**client**)

```ts
useAction(action, { onSuccess?(data, input), onError?(error, input), silent? }) →
  { execute(input): Promise<ActionResult<O>>, isPending, result, data, error, fieldErrors, reset }
<ActionEventsProvider onError={(e) => toast.error(e.message)} onSuccess?>…</ActionEventsProvider>
```

`execute` never rejects (network failures become `EXTERNAL_SERVICE`). The provider is the global toast hook-in point;
a call-site `onError` overrides it, `silent: true` suppresses it. No UI imports.

### `defineRoute` — `@/lib/routes`

```ts
defineRoute({
  name: string; auth: AuthKind | 'cron' | 'none'; feature?: FeatureKey;
  query?: Zod; body?: Zod; params?: Zod; rawBody?: true; maxBodyBytes?: number /* 1 MiB */;
  handler: ({ request, ctx, query, body, params, requestId, log }) => Promise<O | Response>;
}): (request, { params: Promise<…> }) => Promise<Response>
json(payload, status?, requestId?) · verifyCronSecret(request)
```

Envelope `{ ok: true, data } | { ok: false, error: PublicError }`, status from the error code, `x-request-id` on every
response, `retry-after` for rate limits. Always dynamic (`connection()`). `cron` = `Authorization: Bearer
$CRON_SECRET` (constant-time); `none` = handler verifies the caller (webhooks); for both, `feature` checks the platform
switch. Return a `Response` to stream, redirect or send files.

### Request path — `src/proxy.ts`, `@/lib/request-path` (**isomorphic**), `getRequestPathname()` (`@/lib/routes`)

`src/proxy.ts` (Next 16's middleware) runs before every page request (not `/api`, `_next` or static files): it
redirects visitors without a session cookie on `/teach`, `/learn`, `/admin` and `/institute` to
`/sign-in?next=<path+query>` (cookie presence only — no database; shells re-check the session), and copies the path
into the `x-pathname` / `x-search` request headers (client-sent values are overwritten). Server components read them
with `getRequestPathname()` / `getRequestUrlPath()` (null without the proxy, e.g. in tests). Layouts are not
re-rendered on client-side navigations, so use the path for first-render decisions (the teacher shell redirects to
onboarding on the server) and keep `usePathname()` checks for soft navigations (`SectionFrame`, `RouteGuard`, which
are server-rendered with the right path). Helpers: `isProtectedPath`, `signInUrlFor(path, search?)`, `matchesPrefix`.

## Context and tenancy

### `@/lib/context`

| Function | Returns |
|---|---|
| `getViewer()` / `getOptionalViewer()` | `Viewer` `{ userId, name, email, image, emailVerified, timeZone, platformRole, isPlatformAdmin, onboardedAt, memberships: { orgId, orgType, orgName, orgSlug, brandColor, roles[] }[] }` (throws `UNAUTHENTICATED` / null) |
| `getTeacherContext()` | `TeacherContext` `{ kind:'teacher', viewer, userId, orgId, org, roles, isOrgAdmin, features, featureResolution, aiTier, timeZone }` — active workspace from the `debrief_ws` cookie, validated against `teacher` memberships; without a valid cookie (new device/session): the **last-used** workspace (`teacher_profiles.lastActiveOrgId`), then the workspace with the **most teaching activity** (batches taught + classes hosted), then personal; `FORBIDDEN` if the user teaches nowhere |
| `getTeacherContextFor(orgId)` | same, for an explicit workspace |
| `getTeacherContextForJob(teacherId, orgId)` | same shape, built from ids for jobs/webhooks (no session); `FORBIDDEN` if the teacher lost access |
| `setActiveWorkspace(orgId)` | sets the cookie after checking membership and remembers it as `teacher_profiles.lastActiveOrgId` (call from an action) |
| `getStudentContext()` | `StudentContext` `{ kind:'student', viewer, userId, studentIds, rosters: { studentId, orgId, orgName, batchIds }[], teachers: { teacherId, orgId }[], features (union of student sides), portal, timeZone }` |
| `requireStudentFeature(ctx, key, { teacherId, orgId })` | throws unless that teacher teaches the student and has `key` on (student side) |
| `studentIdIn(ctx, orgId)` | the student's roster id in a workspace |
| `getInstituteContext(slug)` / `getInstituteContextById(orgId)` | `InstituteContext` `{ kind:'institute', viewer, userId, orgId, org, role: 'owner'|'admin'|'platform_admin' }` (others → `NOT_FOUND`) |
| `getAdminContext()` | `AdminContext` (non-admins → `NOT_FOUND`) |
| `teachingWorkspaces(viewer)`, `pickTeachingWorkspace(viewer, cookie, { lastActiveOrgId?, activity? })` (pure), `loadWorkspaceFallback(userId)`, `ACTIVE_WORKSPACE_COOKIE` | helpers |

All loaders are cached per request (`React.cache`). Server Components that call them must sit behind `<Suspense>`
(cacheComponents).

### `@/lib/rbac` (**isomorphic**)

`WORKSPACE_ACTIONS`, `ROLE_PERMISSIONS`, `can(subject, action, { orgId })`, `assertCan(...)`, `hasRole(subject, orgId,
...roles)`, `rolesIn(subject, orgId)`, `canManageOwned(subject, { orgId, ownerId })`. A `Viewer` is a valid subject.

### `@/lib/tenancy` — core account/workspace services

`createUserRecord({ name, email, password?, emailVerified?, platformRole?, timeZone? })`, `setPlatformRole(userId, role)`,
`ensureTeacher(userId, { workspaceName? }) → { orgId, created }` (personal workspace + owner/teacher roles + profile;
idempotent), `createInstitute({ name, ownerId, slug?, timeZone?, brandColor? }) → { orgId, slug }`,
`addMember(orgId, userId, role, { invitedById? })`, `removeMemberRole(orgId, userId, role)`,
`createBatch({ orgId, name, teacherId, kind?, expectedSize?, color? }) → { batchId }` (adds the lead teacher),
`upsertRosterStudent({ orgId, name, email, phone?, userId?, addedVia?, addedById? }) → { studentId, created }`,
`linkStudentAccount({ studentId, userId })` (also adds the `student` membership), `enrollStudent({ batchId, studentId })`,
`setTeacherFeatures(userId, keys)`, `getUsersByEmail(emails)`, `slugify`, `uniqueSlug`, `normalizeEmail`.

### Auth — `@/lib/auth`, `@/lib/auth/client` (**client**)

Server: `getAuth()` (Better Auth instance, lazy), `getSession() → AuthSession | null` `{ sessionId, expiresAt, user: { id,
email, name, emailVerified, image } }`. Client: `authClient`, `signIn`, `signUp`, `signOut`, `useSession`,
`requestPasswordReset`, `resetPassword`, `sendVerificationEmail`. Extra user fields: `platformRole` (read-only),
`timeZone` (settable at sign-up). Routes under `/api/auth/*`; Google appears when `GOOGLE_CLIENT_ID/SECRET` are set.

## Features

### Keys, catalog, types (**isomorphic**: `@/lib/features/keys`, `/catalog`, `/types`, `/resolve`)

- `FEATURE_KEYS` (18, tuple), `FeatureKey`, `isFeatureKey`, `CORE_MODULE_KEYS = ['_platform', '_admin']`, `ModuleKey`,
  `FEATURE_STATUSES = ['off','beta','on']`.
- `FEATURE_CATALOG[key]` → `{ key, name, description, category, dependsOn, defaultPricePaise, teacherFacing,
  studentFacing, studentBenefit }`; `FEATURE_CATEGORIES`, `dependenciesOf`, `dependantsOf`, `withDependencies`.
- Pure engine: `resolveFeatures({ userId, org, platform, institutePolicy, selection }) → { effective, available,
  states: Record<key, { available, selected, effective, reason, missingDependencies }> }`; reasons:
  `platform_off | not_in_beta | institute_blocked | dependency_unavailable | not_selected | dependency_off`.
  `validateSelection(requested, available) → { selection, added, rejected, ok }`, `dependantsToDeselect(key,
  selection)`, `studentSide(effective) → { features, deliverable, portal }` (`features` is empty when the teacher's
  `student_portal` is off — what students may see; `deliverable` is for email-only delivery), `platformAllows(...)`,
  `FEATURE_TOPO_ORDER`.

### Server — `@/lib/features`

`isEnabled(scope, key)`, `requireFeature(scope, key)` (throws `FEATURE_DISABLED`), `resolveEffectiveFeatures({ userId,
orgId })`, `isFeatureEnabledFor({ teacherId, orgId }, key)` (false once the teacher lost access — see
`teacherHasAccess`), `teacherHasAccess({ teacherId, orgId })` (active `teacher` membership, account not disabled,
workspace not suspended), `studentFeaturesFor({ teacherId, orgId }) → { features, deliverable, portal }` (the one check
for "this teacher's student side is visible to this student": `features` already requires the teacher's portal),
`isPlatformEnabled(key, { userId?, orgId? })`, `validateTeacherSelection({ userId, orgId }, requested)`,
`loadPlatformFeatures()`, `loadTeacherSelection(userId)`. A `FeatureScope` is anything with `features: ReadonlySet`
(TeacherContext, StudentContext).

`<FeatureGate feature fallback? scope? owner?={ teacherId, orgId, audience }>` — server component; renders nothing when
off. Pass the context you loaded as `scope` (recommended).

### Client — `@/lib/features/client` (**client**)

`<FeaturesProvider features={[...ctx.features]}>`, `useFeatures()`, `useFeature(key)`, `<ClientFeatureGate feature>`.

## Feature registry and module contract

`src/features/<key>/` (18 features) and the always-on core modules `src/features/_platform/` (profile, onboarding,
batches, invites, institutes) and `src/features/_admin/` (admin console) each contain:
`manifest.ts`, `index.ts` (public API), `jobs.ts` (`jobs: JobDefinition[]`), `assistant.ts` (`assistantTools:
AssistantTool[]`), `seed.ts` (`seed: FeatureSeed`) and placeholder `*.contribution.tsx` components. Core modules are
never in `FEATURE_KEYS`; the engine treats them as always on.

`FeatureManifest = FeatureDefinition & ModuleContributions`; `CoreModuleManifest = { key, name, description } &
ModuleContributions`. Contributions (all optional, all lazy so the registry stays light and server-safe):

| Field | Shape | Used for |
|---|---|---|
| `nav.teacher` / `.student` / `.admin` / `.institute` | `NavItem { id, label, href, icon (lucide name in PascalCase, must be in `NAV_ICONS`), order, match?, group? }` | shells' navigation (`{orgSlug}` placeholder in institute hrefs); icon names pass straight to the shell |
| `classTabs` | `{ id, label, order, audience: 'teacher'\|'student', statuses?: ClassStatus[], component: () => import(...) }` | tabs on the class page (`ClassTabProps { classId, orgId, audience }`); `statuses` limits the tab to those class statuses (omit = all) |
| `classesHeaderActions` | `{ id, order, load }` | buttons in the `/teach/classes` header (`ClassesHeaderActionProps { orgId, teacherId }`), e.g. recording's "Record by link" |
| `calendarEvents` | `{ id, order, load: () => import(...) }`, module `default: (CalendarEventsQuery) => Promise<ContributedCalendarEvent[]>` | extra events on the teacher and student calendars (assignment deadlines). Students: the query lists only teachers whose student side of the feature is on. See `docs/features/scheduling.md#calendar-events-calendarevents` |
| `dashboardWidgets` | `{ id, kind: 'counter'\|'panel', order, load }` | teacher home (`DashboardWidgetProps { orgId, teacherId }`) |
| `studentHomeWidgets` | `{ id, order, load }` | student home (`StudentHomeWidgetProps { userId, studentIds }`) |
| `settingsSections` | `{ id, label, order, load }` | teacher settings (`SettingsSectionProps { userId, orgId }`) |
| `assistantTools` | `() => import('./assistant')` | assistant (only effective features' tools) |
| `fileAccess` | `() => import('./file-access')` exporting `canReadFile(req): Promise<boolean>` | `/api/files/[id]` grants for files with `files.feature = key` |

`studentFacing`, `teacherFacing`, `studentBenefit` come from the catalog (feature picker: "what students get").

Registry (`@/features/registry`, no server-only imports): `featureManifests`, `coreModules`, `allModules`,
`getManifest(key)`, `isModuleOn(key, effective)`, `getNav(audience, effective) → NavItem[]`,
`getContributions(effective, kind, { audience? }) → (Contribution & { module })[]` (sorted by `order`),
`loadAssistantToolsFor(effective) → AssistantTool[]`, `canReadFileViaModule(req)`.
Aggregators (server-only): `@/features/jobs` (`featureJobs`, `allJobs`, `jobRegistry`), `@/features/assistant-tools`
(`allAssistantTools`, `assistantToolsFor(effective)`), `@/features/seeds` (`featureSeeds`).

## Jobs

`@/lib/jobs`:

```ts
defineJob({ name, feature?, alwaysRun?, schema, handler(payload, ctx: JobContext), maxAttempts? = 5, timeoutMs? = 5min,
            backoff?: (attempt) => ms | { baseMs, maxMs } })            // default exponential 15s → 1h ± 20%
enqueue(job | name, payload, { runAt?, delayMs?, dedupeKey?, orgId?, teacherId?, maxAttempts?, db? })
  → { id, deduped }
drainJobs(registry, { max? = 50, timeMs? = 50s, concurrency?, scheduler? }) → { claimed, succeeded, failed, dead, skipped, reaped, durationMs }
runWorker(registry, { signal, concurrency?, pollMs?, graceMs?, scheduler? })
defineSchedule({ job, cron, timeZone? = 'Asia/Kolkata', name? = job.name, payload?(firesAt) }) → ScheduleDefinition
createScheduler(schedules, registry?) → { schedules, tick(now?) → newly queued count }
parseCron(expr) · nextCronOccurrence(cron, after, timeZone) · scheduleDedupeKey(schedule, firesAt)
claimJobs, runClaimedJob, reapStuckJobs(lockTimeoutMs?), createJobRegistry(list), setJobRegistry, platformJobs
JobContext = { jobId, name, attempt, maxAttempts, orgId, teacherId, log, signal }
```

Statuses: `queued → running → succeeded | failed (retry at runAt) | dead | skipped | cancelled`. A job queued with
`teacherId` + `orgId` completes as `skipped` (`result: { skipped: 'no_access' }`) once that teacher lost access
(`teacherHasAccess`). Feature jobs re-check the feature for `teacherId` (or the platform switch without one) and
complete as `skipped` (`feature_off`) when off. `alwaysRun: true` skips both checks — for cleanup that must happen when
a feature is off or access is gone (removing a scheduled recording bot); such handlers gate creation themselves. Non-retryable
`AppError`s and invalid payloads dead-letter immediately. `dedupeKey` makes enqueue idempotent across all states.
Pass `db: tx` to enqueue inside a transaction. Platform jobs: `platform.send_email`, `notifications.send_email`.
Register feature jobs in the feature's `jobs.ts`; `recording.webhook` exists as a stub.

**Recurring jobs (schedule registry).** A module's `jobs.ts` may also export `schedules: ScheduleDefinition[]`
(`defineSchedule`; the job must be in `jobs` too) and `src/features/jobs.ts` lists it in `featureSchedules`. The cron is
5 fields (`minute hour day-of-month month day-of-week`; `*`, ranges, steps, lists) evaluated as wall-clock time in
`timeZone`. `jobScheduler.tick()` runs on every worker poll, every inline drain and every `/api/cron/jobs` call and keeps
the **next** run of each schedule queued with `runAt` = its fire time and dedupe key `schedule:<name>:<fire time ISO>`,
so a period is queued exactly once however many processes tick (an in-process memo avoids touching the database more
than once per period). Runs missed while nothing was ticking still run once when a worker comes back (the row was
already queued). Jobs never reschedule themselves. Current schedules: `student_insights.nightly` (`30 1 * * *`),
`notifications.daily_digest` (`0 18 * * *`), both Asia/Kolkata.

## AI

`@/lib/ai` (all calls go through here; tests and dev use `AI_PROVIDER=fake`):

```ts
ai.generate / generateText({ feature, task, caller, kind? = 'generate', system?, prompt?, messages?, temperature?,
                             maxTokens?, signal?, model?, tools?, toolChoice? }) → { text, toolCalls, finishReason, usage, model }
ai.generateObject({ ...same, schema: Zod, schemaName?, strict? = false }) → { object, usage, model, repaired }
ai.stream / streamText({ ...same }) → { events: ReadableStream<AiStreamEvent>, final: Promise<AiTextResult> }
toSSE(events) → ReadableStream<Uint8Array>      parseToolArguments(tool, call)      toolSpec(tool)      extractJson(text)
aiCallerForTeacher(teacherId, orgId, orgMaxTier?) · aiCallerForPlatform()
AiCaller = { userId, orgId, teacherId?, aiTier: AiTier }        // a TeacherContext is an AiCaller
// multimodal: prompt / user message content may be parts
prompt?: string | AiContentPart[];  pdfEngine?: 'native' | 'mistral-ocr' | 'cloudflare-ai'
AiContentPart = { type:'text', text } | { type:'image', url /* https: or data:image/…;base64 */, detail? }
              | { type:'file', filename, data /* data:application/pdf;base64,… */ }
imagePart(mime, bytes) · pdfPart(filename, bytes) · toDataUrl(mime, bytes) · contentText(content) · isAiImageMime
AiStreamEvent = text{delta} | tool_call{call} | done{finishReason, usage, model} | error{code, message}
```

Tiers: `DEFAULT_AI_TIERS` (`economy` haiku-5.5 + gemini-3.8-flash for long context, `standard` sonnet-5.5, `premium`
opus-5.5), `AI_TASK_KINDS = chat | generate | long_context`, `loadAiTiers()` (DB overrides merged, 30 s cache),
`invalidateAiTierCache()`, `effectiveTier(tiers, chosen, orgMax)`, `resolveTeacherAiTier(teacherId, orgMax)`,
`mergeTiers`, `modelFor`. Every call writes `ai_usage` (tokens, cost in micro-USD from OpenRouter's `usage.cost`,
latency, status). Fake provider: `registerAiFixture(task, fixture | fixture[] | fn)`, `clearAiFixtures()`,
`getFakeAiRequests()`; without a fixture, structured calls get a value sampled from the JSON schema.
**Multimodal:** user content may be parts (text, images, PDFs) for `generate`, `generateObject` and `stream`. OpenRouter
gets `text`, `image_url` (`{ url, detail? }`) and `file` (`{ filename, file_data }`) parts; `pdfEngine` adds the
`file-parser` plugin (`mistral-ocr` for scans on models without native PDF input; paid per page). Malformed parts (an
`http:` image, a non-PDF data URL) throw `INTERNAL` before any call. The fake provider records the parts (fixtures
receive them in `req.messages`) and counts each attachment as ~1000 prompt characters; metering is unchanged. Callers
cap attachment size themselves (inline base64; e.g. syllabus scans ≤ 8 MB).
Assistant tools: `defineAssistantTool({ name, feature, kind: 'read'|'action', description, input, summarize?, run(input,
teacherCtx) })` (`@/lib/ai/tools`).

## Recall.ai

Optional: check `recallEnabled()` before showing or doing anything with the bot; `getRecall()` throws without a key.

`@/lib/recall`: `getRecall(): RecallProvider` with `createBot(input, { retry? })`, `getBot`, `updateBot`, `deleteBot`
(404 = ok), `leaveCall`, `deleteMedia`, `getRecording`, `getTranscript`, `downloadTranscript(url)`,
`downloadParticipants(url)`, `downloadParticipantEvents(url)`, `downloadSpeakerTimeline(url)`.
`CreateBotInput = { meetingUrl, botName?, joinAt?, metadata: Record<string,string>, languageCode?, retentionHours?,
automaticLeave? }` — put `orgId`, `teacherId`, `classId`, `recordingId` in `metadata`; the webhook intake reads them.
Webhooks: `verifyRecallWebhook({ headers, rawBody, secrets?, now?, toleranceSec = 300 })`, `parseRecallWebhook(json) →
bot_status | artifact | unknown`, `ingestRecallWebhook({ headers, rawBody }) → { webhookEventId, duplicate, event, owner }`,
`attachWebhookJob`. Helpers: `transcriptToSegments`, `detectMeetingPlatform`, `isSupportedMeetingUrl`. Fake:
`getFakeRecall()`, `resetFakeRecall()`, `advanceFakeBot(botId, code)`, `fakeWebhookEvent(...)`, `signRecallWebhook(...)`.

## Storage

`@/lib/storage`: `putObject({ key?, body, contentType })`, `getSignedUploadUrl({ key, contentType, sizeBytes,
expiresInSec? })`, `getSignedDownloadUrl({ key, filename?, disposition?, expiresInSec? })`, `deleteObject`, `getObject`,
`headObject`. Files table: `createFileRecord({ orgId, ownerId, filename, mimeType, sizeBytes, purpose, feature?, db? }) →
{ file, uploadUrl, uploadMethod, uploadHeaders, expiresAt }`, `markFileReady(fileId)`, `getFileRow(fileId)`,
`softDeleteFile(fileId)`, `validateUpload(...)`, `isMimeAllowed(purpose, mime)`. Access: `assertCanReadFile(viewer,
file, moduleCheck)`, `assertCanManageFile`, `assertCanUploadTo`. Keys: `buildStorageKey`, `sanitizeFilename`.
Providers: S3 (any S3-compatible), `local-fs` (dev/test only; signed `/api/files/local/<key>` URLs), `none` (throws).

## Email

`@/lib/email`: `sendEmail({ to, template, data, replyTo?, idempotencyKey? })` (typed per template),
`sendEmailUnchecked(...)` (validates `data`), templates `verify-email | reset-password | invite-batch | invite-institute
| notification | digest` (`digest`: `{ subject, heading, intro?, sections: { heading, items: { text, url? }[], more? }[],
actionLabel?, url?, footer? }` — multi-section list email used by the daily digest), `renderEmail(template, data)`, `EMAIL_TEMPLATE_SCHEMAS`, `getOutbox()` / `clearOutbox()` (console provider). Prefer enqueueing
`sendEmailJob` from actions.

## Notifications

`@/lib/notifications`: `notify({ feature, type, orgId, teacherId, audience: 'teacher'|'student', userIds, title, body?,
href?, data?, email?: boolean | { actionLabel?, byDefault? = true }, respectPreferences? = true, db? }) →
{ delivered, emailed, suppressed: false, muted } | { suppressed: true, reason: feature_off | notifications_off |
no_recipients | muted }` — suppressed when the feature (student side for students) or `notifications` is off for that
teacher. Then **each recipient's notification preferences apply** (`notification_preferences`: exact type, then the
whole feature, then the caller's default — `email` is the default for instant email): in-app row, queued email copy,
both or nothing. Rows emailed instantly get `emailedAt`, so the daily digest skips them. Features normally call the
notifications feature's `notifyUsers()` (adds the catalog's email default and action label, dedupe, bell data).
`resolveDeliveryPreference(rows, type, feature, defaults)` is the pure rule. `unreadCount(userId)`,
`markRead(userId, ids?)`.

## Usage

`@/lib/usage`: `track(actor, '<feature>.<verb>', props?, { orgId?, teacherId?, quantity?, db? })` — actor is a
Teacher/Student/Admin context, `{ kind: 'system' }` or `{ kind: 'explicit', ... }`; never throws.
`@/lib/usage/query`: `dailyActiveUsers(range, role, filter?)`, `eventsByFeature`, `eventsByName`, `usageByTeacher`,
`usageByOrg`, `aiUsageSummary(range, groupBy: feature|model|tier|teacher|org|day, filter?)`.

## Audit

`@/lib/audit`: `audit({ userId, orgId?, requestId?, ip? }, action, { type, id? }, diff?, { db? })`, `diffOf(before, after)`.

## Billing

`@/lib/billing/pricing` (**isomorphic**): `priceFor(selection, settings) → { lines[{ key, name, pricePaise, autoAdded }],
basePaise, featuresPaise, subtotalPaise, taxRateBps, taxPaise, totalPaise }`, `priceOf`, `DEFAULT_PRICING_SETTINGS`,
`PaymentProvider` (interface only). `@/lib/billing`: `loadPricingSettings()`, `teacherMonthlyCost(userId)`.

## Database

`@/lib/db`: `getDb(): Db`, `withTransaction(fn, db?)`, `migrateDb()`, `closeDb()`, `pingDb()`, `getDbKind()`, types
`Db`/`Tx`; scoping helpers `inOrg(table, orgId, ...conds)`, `requireRow(row, entity)`, `assertInOrg(row, orgId, entity)`,
`first(rows)`. `DATABASE_URL=pglite://<dir>` (or `pglite://memory`) selects PGlite, else postgres.js (`prepare: false`
for poolers). Column names are snake_case (`casing: 'snake_case'`). Schema: `@/db/schema` re-exports every domain file;
ids via `newId(prefix)`.

## Errors, results and utilities

- `@/lib/errors` (**isomorphic**): `AppError(code, { message?, fieldErrors?, feature?, provider?, retryAfterSec?,
  retryable?, cause? })`, codes `UNAUTHENTICATED FORBIDDEN NOT_FOUND VALIDATION CONFLICT FEATURE_DISABLED LIMIT_REACHED
  RATE_LIMITED EXTERNAL_SERVICE INTERNAL`, `HTTP_STATUS`, constructors `unauthenticated forbidden notFound(entity)
  validation(fieldErrors) conflict featureDisabled(key) limitReached rateLimited external(provider, cause) internal`,
  `fromZodError`, `toPublicError(error, requestId?)`, `isAppError`, `isNextControlFlowError`.
- `@/lib/result`: `ActionResult<T>`, `ok`, `fail`, `isOk`, `fieldErrorsOf`.
- `@/lib/logger`: `logger`, `childLogger({ requestId, userId, orgId, feature, … })`, `newRequestId()`, `errorForLog`.
- `@/lib/env`: `getEnv(): ServerEnv`, `parseEnv(source)`, `EnvError`, `clientEnv`.
- `@/lib/ids`: `newId(prefix)`, `idFor(entity)`, `isId(value, prefix?)`, `randomToken()`, `ID_PREFIXES`.
- `@/lib/dates`: `formatDate`, `formatTime`, `formatDateTime`, `formatRelative`, `formatSeconds`, `fromZonedDateTime`,
  `zonedParts`, `startOfDayInZone`, `toDateKey`, `addMinutes`, `addDays`, `isValidTimeZone`, `DEFAULT_TIME_ZONE`.
- `@/lib/money`: `rupeesToPaise`, `paiseToRupees`, `formatINR`, `formatMonthly`, `applyBps`.
- `@/lib/validation`: `zId(prefix?)`, `zEmail`, `zSlug`, `zText`, `zOptionalText`, `zTimeZone`, `zHttpUrl`, `zDateKey`,
  `zTimeOfDay`, `zPagination` + `toLimitOffset`, `zDateRange`, `zBoolish`.

## Testing

`@/lib/testing` (tests only): `createTestDb()` (fresh migrated PGlite per call, routes `getDb()` to it), `makeUser`,
`makeTeacher({ features? })`, `makeInstitute(ownerId)`, `makeStudent({ orgId, teacherId, batchId? })`, `platformOn(keys?,
status?)`, `setBeta(key, { userIds?, orgIds? })`, `actAs(user | null, { workspace? })`, `disableUser`. The Vitest setup
(`tests/support/setup.ts`) mocks `next/headers`, `next/cache`, `after()`/`connection()` and the session, and exports
`flushAfter()`. Feature integration tests should prove: happy path, cross-tenant denial, blocked when the feature is off.

## API routes

| Route | Wrapper | Notes |
|---|---|---|
| `GET/POST /api/auth/[...all]` | Better Auth handler | the one route not built with `defineRoute` |
| `GET /api/health` | `auth: 'none'` | `{ status, db, version }`; 503 when the DB is down |
| `GET/POST /api/cron/jobs` | `auth: 'cron'` | ticks the schedule registry, then drains jobs (`?max=`), `maxDuration = 60` |
| `POST /api/webhooks/recall` | `auth: 'none'`, raw body (403 only when recording is platform-`off`; beta works, the job re-checks per teacher) | verify → `webhook_events` (unique per delivery id) → enqueue `recording.webhook` (dedupe key) → 200 |
| `POST /api/files/upload-url` | `auth: 'user'` | `{ orgId, filename, mimeType, sizeBytes, purpose, feature? }` → presigned PUT |
| `GET/PATCH/DELETE /api/files/[id]` | `auth: 'user'` | download (302 to a signed URL), confirm upload, delete |
| `GET/PUT /api/files/local/[key]` | `auth: 'none'` + HMAC | dev-only object store for `local-fs` |

---

## Decisions

Recorded where the plan left room or where reality differed.

1. **Versions.** Latest stable releases pinned exactly, except: TypeScript **6.0.3** (7.x is the native compiler and
   typescript-eslint supports `<6.1`), ESLint **9.39.5** (eslint-config-next's plugins don't support 10 yet).
   `postgres` is 4.1.1 (drizzle accepts `>=3`). `tsx` is a production dependency because the worker and migrate images
   run TypeScript. `svix` is a dev dependency used only to cross-check our webhook verifier.
2. **Roster students.** Per-workspace `students` rows (in `batches.ts`) exist before a person has an account (imports,
   email-only delivery) and link to `users` on invite acceptance. All per-student data references `students.id`;
   `StudentContext.studentIds` lists the viewer's roster rows. `orgs.ts` keeps the global `student_profiles`.
3. **Teacher feature selection is per teacher**, not per workspace (they pay for it); institute policy narrows it
   inside an institute. Institute policy rows: missing = allowed.
4. **Teacher role.** A teacher context requires a `teacher` membership; personal workspaces get `owner` + `teacher`;
   institute owners who teach also hold `teacher`. Memberships are one row per role.
5. **Student features** = union of their teachers' student-side features for nav and `defineAction`; handlers must
   call `requireStudentFeature` for the resource owner. `student_portal` gates `/learn` itself.
6. **Catalog lives in lib** (`src/lib/features/catalog.ts`) so the engine resolves dependencies without importing
   `src/features`; manifests spread their catalog entry and add contributions.
7. **Jobs registry is passed in** (`drainJobs(jobRegistry)`, `runWorker(jobRegistry)`); `lib` never imports features.
   `instrumentation.ts` registers it for inline mode.
8. **Inline jobs for PGlite.** One process can open a PGlite directory, so with PGlite (default `JOBS_INLINE=true`)
   the app runs due jobs in-process (after the enqueuing response and on a poller). Use Postgres to run a separate
   worker. PGlite is migrated automatically on server start.
9. **Local data outside the repo.** PGlite and `local-fs` files default to `DATA_DIR` (a per-checkout folder in the
   user's data directory, e.g. `%LOCALAPPDATA%\debrief\<checkout>-<hash>`): Turbopack's watcher loops when the
   database writes inside the watched tree. Auth rate limits: on in production, `AUTH_RATE_LIMIT=false` turns them
   off (Playwright), `AUTH_SIGN_IN_MAX_PER_MINUTE` (default 10). Sign-ins record `platform.signed_in`.
10. **Lazy env.** `getEnv()` parses on first use (and on server start via instrumentation, skipped during
   `next build`), so images and CI builds need no runtime secrets. Production refuses implicit fakes: AI, Recall and
   email providers must be configured or explicitly set to `fake`/`console`; `local-fs` storage is refused; storage is
   `none` (throws when used) until S3 is configured.
11. **Recall webhooks.** Implemented Recall's HMAC scheme ourselves (both `webhook-*` and legacy `svix-*` headers,
    several secrets for rotation, ±5 min replay window). Unknown event codes are not errors. The intake stores every
    delivery once and always re-enqueues with a dedupe key (recovers a crash between store and enqueue).
12. **File access.** Uploader and workspace owners/admins can read; other access is granted by the owning module's
    `manifest.fileAccess`; everything else is `NOT_FOUND`. Upload is two-step (presigned PUT, then `PATCH` to confirm).
13. **Admin/institute visibility.** Non-admins get `NOT_FOUND` (not `FORBIDDEN`) for the admin console and for
    institutes they don't manage, so their existence doesn't leak. Cross-tenant rows are `NOT_FOUND` too.
14. **AI.** Structured output uses `json_schema` with `strict: false` by default (zod optional fields aren't strict-mode
    compatible) plus zod validation and one repair retry. Usage cost is stored in micro-USD. Admins may add tiers and
    deactivate defaults via `ai_tiers`. Models chosen from the OpenRouter model list in November 2026.
15. **Pricing.** Base fee ₹299/month by default, tax 0 bps (prices tax-inclusive) until the admin sets GST.
16. **Better Auth.** Database sessions with a 5-minute cookie cache (contexts still re-read the user row, so disabled
    accounts lose access immediately; disabled users can't create sessions), email verification required in
    production, Google with account linking, database-backed rate limits in production.
17. **IDs** are 26-char time-sortable base32 after the prefix (`cls_01jd…`); `ID_PREFIXES` is the registry.
18. **Logging** redacts emails, tokens, cookies, passwords and API keys by path; 4xx outcomes log at info without stacks.
19. **E2E**: Playwright runs the production build on a fresh PGlite directory with fake providers; the sign-in page
    test is `fixme` until phase 2 builds the page (see `docs/plans/backlog.md`).
