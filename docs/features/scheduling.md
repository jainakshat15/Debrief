# scheduling — Classes and calendar

Teachers schedule classes (one, or a weekly series) for batches and/or students, with a meeting link; students get an
invite by email (and in-app when they have an account), RSVP, and join from 10 minutes before the start. The class
page is a shell with a **tab registry** that other features plug into.

## Routes

| Route | Who | What |
|---|---|---|
| `/teach/classes` | teacher | Classes list: "Classes to review" strip, search, batch / subject → chapter filters, status chips (All · Upcoming · Needs review · Processing · Past · Cancelled), grouped Upcoming then Past. "Schedule a class" dialog. Header buttons from `classesHeaderActions` contributions (between "Calendar" and "Schedule a class"). |
| `/teach/classes/[classId]?tab=` | teacher | Class page: header (batches, subject › chapter, date, time range, platform, invited, status), actions (Open in Google Calendar, Reschedule, ⋯ Edit class details / Cancel class), tab bar from the registry. |
| `/teach/calendar?d=` | teacher | Month / Week / Agenda (Agenda by default on phones), batch + subject filters, batch colour legend, planned rows from the planner (dashed "planned" chips), events from `calendarEvents` contributions (e.g. assignment deadlines), click an empty day / hour (today on) to schedule there. |
| `/learn/classes` | student | Upcoming and past classes across all workspaces (cards with RSVP state). |
| `/learn/classes/[classId]?tab=` | student | Same shell; "Overview" tab with Join button and RSVP; tabs filtered by the class teacher's student-side features. |
| `/learn/calendar?d=` | student | Same calendar, read-only; contributed events only from teachers whose student side of the contributing feature is on. |
| Student home widget | student | `studentHomeWidgets: scheduling.upcoming-classes` ("Your classes", order 11) — the home's only classes block: live and upcoming classes first, then the latest past ones (`lib/home-classes.ts`). Only classes of teachers with `scheduling` **and** the student portal on (`portalOwners` from `@/features/student_portal`); hidden when none. |

Every page checks the feature first and renders `FeatureOffState` (teachers get a link to feature settings);
unknown or other-tenant classes are `notFound()`.

## The class page tab contract (`classTabs`)

`src/features/scheduling/class-tabs.ts` builds the tab bar from `getContributions(features, 'classTabs', { audience })`.

```ts
// in your manifest.ts
classTabs: [
  { id: 'attendance.attendance', label: 'Attendance', order: 35, audience: 'teacher',
    component: () => import('./attendance-tab.contribution') },
  { id: 'summaries.summary-student', label: 'Summary', order: 10, audience: 'student',
    component: () => import('./summary-tab.contribution') },
]
```

1. **Which tabs show.** Teacher page: tabs of features effective in the teacher's active workspace. Student page:
   tabs of the *class teacher's* student-side features (`studentFeaturesFor({ teacherId, orgId })`). A feature that is
   off leaves no tab.
2. **Order.** By `order` (registry order breaks ties). Scheduling's own tab is `order: 5` ("Details & invites" for
   teachers, "Overview" for students). Suggested: Summary 10, Recording 20, Action items 30, Attendance 35,
   Content 40, Questions 50, Topics (syllabus) 60.
3. **URL.** `?tab=<slug>`, slug = the part of `id` after the last dot, lower-cased, without a trailing
   `-student`/`-teacher` (`summaries.summary-student` → `summary`). One slug per audience (first wins).
4. **Default tab.** Upcoming classes open on Details/Overview; classes that already happened open on the first other
   tab (Summary when `summaries` is on). `pickClassTab(tabs, requested, upcoming)`.
5. **Rendering.** Only the active tab renders, on the server, inside `<Suspense>` (skeleton fallback). The component is
   an async Server Component receiving `ClassTabProps { classId, orgId, audience }`.
6. **Access.** The page has already checked that the viewer may see the class (teacher host / co-teacher / workspace
   admin; student invited or enrolled in one of its batches). Your tab must still scope its queries by `orgId` and
   the viewer (e.g. a student sees only their own attendance).
7. **Statuses.** Optional `statuses: ClassStatus[]` limits a tab to classes in those statuses
   (e.g. `statuses: ['recording', 'processing', 'needs_review', 'ready']` for a Recording tab); omit it to show the
   tab for every status. Applied by `getClassTabs(features, audience, { status })` before slugs are deduplicated, so a
   hidden tab's `?tab=` falls back to the default tab. Tabs without a filter still render their own empty state for
   classes they have nothing for yet ("The summary appears after the class").

## Classes page header actions (`classesHeaderActions`)

Features add buttons to the `/teach/classes` header (after "Calendar", before "Schedule a class"):

```ts
classesHeaderActions: [{ id: 'recording.record-by-link', order: 10, load: () => import('./record-by-link.contribution') }]
```

The default export receives `ClassesHeaderActionProps { orgId, teacherId }`, renders its own button + dialog (client
island) and handles its errors (toasts / inline). Only effective features' actions render. Planned: recording's
"Record by link" and "Upload a recording".

## Calendar events (`calendarEvents`)

Other features add events to both calendars:

```ts
calendarEvents: [{ id: 'assignments.deadlines', order: 50, load: () => import('./calendar-events.contribution') }]
// module: export default async function loadCalendarEvents(query: CalendarEventsQuery): Promise<ContributedCalendarEvent[]>
```

- `CalendarEventsQuery` is `{ audience: 'teacher', userId, orgId, teacherId, from, to, timeZone }` or
  `{ audience: 'student', userId, rosters: { studentId, orgId, batchIds }[], teachers: { teacherId, orgId }[], from, to,
  timeZone }`. Return `ContributedCalendarEvent { id, title, start, durationMin (0 = a moment, e.g. a deadline),
  status?, subtitle?, href?, tone?, variant?: 'solid' | 'planned', batchIds, subjectId }`.
- Gating (`server/calendar-events.ts`): only effective features' contributions run (teacher: active workspace; student:
  the union of their teachers' student sides), and for students each contributor gets only the teachers whose student
  side of *that* feature is on — return events owned by those teachers only. Scope your queries by `orgId` and the
  viewer yourself.
- A contributor that throws is logged and skipped; the calendar still renders. Events outside the window are dropped.
- First contributor: assignments' deadlines (`docs/features/assignments.md`).

## Public API (`@/features/scheduling`)

| Export | Use |
|---|---|
| `getClass(ctx, classId)` | One class (`ClassDetail`: summary + invites + `canManage` + `myRsvp`) for a Teacher or Student context. NOT_FOUND across tenants, FEATURE_DISABLED when off. |
| `listClasses(ctx, filter)` | Teacher's classes (hosted or co-taught via batch; `scope: 'workspace'` for admins). Filters: `from`, `to`, `batchId`, `subjectId`, `chapterId`, `phase`, `q`, `limit`. |
| `listStudentClasses(ctx, { from, to })` | A student's classes across workspaces (only teachers with `scheduling` on). |
| `markClassStatus({ orgId, classId, to, from?, reason?, endedAt?, db? })` | **The** status transition API (recording, uploads, summaries review). Validates `CLASS_TRANSITIONS`, idempotent, compare-and-set (CONFLICT when the row moved on). System-level: authorize before calling. |
| `createClass(ctx, input)` / `prepareClass` + `insertPreparedClasses(tx, …)` + `announcePreparedClasses` | Schedule classes; the split form lets the planner insert many in one transaction. |
| `rescheduleClass`, `cancelClass`, `updateClass`, `inviteMore`, `respondToInvite`, `checkClashes` | Services behind the actions. |
| `classPhase`, `joinWindow`, `CLASS_TRANSITIONS`, `canTransition` | Pure lifecycle helpers. |
| `expandWeekly`, `wallClock`, `weekdayOf`, `addDaysToKey`, `clashesFor`, `overlaps` | Pure recurrence and clash helpers. |
| `getClassTabs(features, audience, { status? })`, `pickClassTab`, `tabSlug`, `tabShowsForStatus` | The tab registry. |

Lifecycle: `scheduled → bot_joining → recording → processing → needs_review → ready`, plus `failed`, `cancelled` and
the new **`completed`** (the class happened but nothing was recorded; set by the auto-complete job).

## Time zones and recurrence

- Classes store `startsAt` (UTC) **and** `timeZone` (the teacher's `user.timeZone`, default `Asia/Kolkata`).
  Forms send a wall-clock date + time; the server converts with `fromZonedDateTime` in the teacher's zone.
- Weekly series expand on **wall-clock dates** in that zone, so an 18:00 class stays 18:00 local across DST changes
  (tested with Europe/London). Up to 52 classes per series; each class has `seriesId` (= first class id) and
  `recurrence { freq: 'weekly', weekdays, until }`. "Cancel this and the following classes" uses the series.
- Pages format in the viewer's zone; calendars convert to wall-clock local dates so the grid shows the viewer's zone.
  The calendar primitives take locale and "today/now" from `ViewerLocaleProvider` (mounted by the shells with the
  viewer's zone), so server and browser render the same.

## Clash detection

A batch (or a student) booked in two overlapping classes blocks scheduling (CONFLICT with a message, "Schedule
anyway" to override); the same teacher teaching two overlapping classes is a warning. The dialog checks live
(debounced) as the teacher edits.

## Invites and notifications

`class_invites` rows for every invitee (batch members minus removed + extra students). On schedule / reschedule /
cancel: in-app notification (`notify`, feature `scheduling`, suppressed when `notifications` is off) for account
holders and an email (`platform.send_email`, idempotent per class + start + student) for everyone on the roster.
Students RSVP ("Going" / "Can't make it"); a reschedule resets replies to "Awaiting reply".

## Start class now

`startClassNow(ctx, { classId, notifyStudents })` (action `startClassNowAction`, button on an upcoming class that hasn't
started): moves `startsAt` to now (same length) and keeps the status `scheduled` — the recording bot's webhooks move it
through `CLASS_TRANSITIONS` as usual; re-queues the class jobs (old reminders go stale, auto-complete follows the new
end); queues `recording.schedule-bot` through `syncRecordingBots` (the bot joins now when recording is on and the link
is joinable; the job runs as the class's teacher and removes the pending bot when they lost access); tells invited
students (`scheduling.started`, in-app + email). CONFLICT when not scheduled or already started. Tests:
`server/start-now.test.ts`. E2E: `tests/e2e/parity-b-classes.spec.ts`.

## Jobs

| Job | When | Does |
|---|---|---|
| `scheduling.reminder` | 24 h and 15 min before (dedupe per class + start) | Notifies invited students (email copy for 24 h) and the teacher; skips if the class moved or was cancelled. |
| `scheduling.auto_complete` | 2 h after the end | Marks a still-`scheduled` class `completed` via `markClassStatus`. |

Both re-check `scheduling` for the owning teacher (skipped when off).

## Data

`classes` (+ `time_zone`, `series_id`, `recurrence`; status `completed`), `class_batches`, `class_invites` — in
`src/db/schema/classes.ts`. Migration `drizzle/0001_*.sql` (to be regenerated by the integrator).

## Gating checklist

- [x] nav (teacher + student) from the manifest
- [x] pages: feature check → `FeatureOffState`; student pages re-check per class teacher
- [x] actions: `defineAction({ feature: 'scheduling' })`; services call `requireFeature` / `studentFeaturesFor`
- [x] jobs: `defineJob({ feature })`
- [x] cross-feature UI: tabs only from effective features; syllabus pickers only when `syllabus` is on; recorder hint only when `recording` is on; planner rows on the calendar only when `planner` is on
- [x] notifications with the feature key; usage `scheduling.*`; assistant tools via the manifest

## Assistant tools

Read: `scheduling_list_classes` (this week by default), `scheduling_find_class`, `scheduling_get_class`.
Actions (confirmed first): `scheduling_schedule_class`, `scheduling_reschedule_class`, `scheduling_cancel_class`.

## Tests

- `lib/lib.test.ts` — recurrence (IST, DST, caps), clashes, transitions, join window.
- `server/scheduling.test.ts` — create + invite fan-out (in-app, email jobs, reminders), weekly series in the
  teacher zone, clash CONFLICT and override, field errors, reschedule + notify, cancel following, student list / RSVP /
  denial, other-tenant NOT_FOUND, gating off at platform / teacher / institute, students lose access when off,
  `markClassStatus` transitions and the auto-complete job.
- `tests/e2e/classes-teacher.spec.ts`, `classes-student.spec.ts` (desktop + phone).

## Prototype parity

| Prototype (`admin.html` / `participant.html`) | Route | Status |
|---|---|---|
| `#classes` — header, Classes to review, filters, status chips, Upcoming / Past rows with date block, batch pills, crumb, avatars, status | `/teach/classes` | Done |
| `#classes` — "Record by link", "Upload a recording" | classes header (`classesHeaderActions` from `recording`) | Done |
| Schedule-a-class modal — batch → subject → chapter → topics, title, date/time/duration, link with platform detection, invite students, calendar invites, class context | dialog | Done (+ weekly repeat, live clash check) |
| `#scheduled-details` — header, Details & invites (invites with replies, Invite more, joining details, bot note) | `/teach/classes/[id]` | Done. "Pre-class material" / "Assignments for this class" cards belong to content/assignments tabs. "Start class now (demo)" not built (demo only). |
| Class page tabs (Summary, Action items, Attendance, Content, Q&A, AI context) | tab registry | Shell done; tabs come from other features |
| `#calendar` — Today ‹ ›, Month / Week / Agenda, batch + subject filters, legend, planned rows, click empty day / hour to schedule | `/teach/calendar` | Done, incl. assignment deadlines (via `calendarEvents`) and dashed planned rows |
| Student home "Your classes" | widget | Done (the only classes block on /learn; "Live now" badge for classes in progress) |
| Student class page header + overview (join, RSVP) | `/learn/classes/[id]` | Done; progress meter ("n of m done") belongs to assignments/content |
| Student calendar | `/learn/calendar` | Done |
