# scheduling — Classes and calendar

Teachers schedule classes (one, or a weekly series) for batches and/or students, with a meeting link; students get an
invite by email (and in-app when they have an account), RSVP, and join from 10 minutes before the start. The class
page is a shell with a **tab registry** that other features plug into.

## Routes

| Route | Who | What |
|---|---|---|
| `/teach/classes` | teacher | Classes list: "Classes to review" strip, search, batch / subject → chapter filters, status chips (All · Upcoming · Needs review · Processing · Past · Cancelled), grouped Upcoming then Past. "Schedule a class" dialog. |
| `/teach/classes/[classId]?tab=` | teacher | Class page: header (batches, subject › chapter, date, time range, platform, invited, status), actions (Open in Google Calendar, Reschedule, ⋯ Edit class details / Cancel class), tab bar from the registry. |
| `/teach/calendar?d=` | teacher | Month / Week / Agenda (Agenda by default on phones), batch + subject filters, batch colour legend, planned rows from the planner, click an empty day / hour (today on) to schedule there. |
| `/learn/classes` | student | Upcoming and past classes across all workspaces (cards with RSVP state). |
| `/learn/classes/[classId]?tab=` | student | Same shell; "Overview" tab with Join button and RSVP; tabs filtered by the class teacher's student-side features. |
| `/learn/calendar?d=` | student | Same calendar, read-only. |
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
7. **Phases.** The registry has no per-status filter, so a tab renders its own empty state for classes it has nothing
   for yet ("The summary appears after the class"). See platform requests.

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
| `getClassTabs`, `pickClassTab`, `tabSlug` | The tab registry. |

Lifecycle: `scheduled → bot_joining → recording → processing → needs_review → ready`, plus `failed`, `cancelled` and
the new **`completed`** (the class happened but nothing was recorded; set by the auto-complete job).

## Time zones and recurrence

- Classes store `startsAt` (UTC) **and** `timeZone` (the teacher's `user.timeZone`, default `Asia/Kolkata`).
  Forms send a wall-clock date + time; the server converts with `fromZonedDateTime` in the teacher's zone.
- Weekly series expand on **wall-clock dates** in that zone, so an 18:00 class stays 18:00 local across DST changes
  (tested with Europe/London). Up to 52 classes per series; each class has `seriesId` (= first class id) and
  `recurrence { freq: 'weekly', weekdays, until }`. "Cancel this and the following classes" uses the series.
- Pages format in the viewer's zone; calendars convert to wall-clock local dates so the grid shows the viewer's zone.

## Clash detection

A batch (or a student) booked in two overlapping classes blocks scheduling (CONFLICT with a message, "Schedule
anyway" to override); the same teacher teaching two overlapping classes is a warning. The dialog checks live
(debounced) as the teacher edits.

## Invites and notifications

`class_invites` rows for every invitee (batch members minus removed + extra students). On schedule / reschedule /
cancel: in-app notification (`notify`, feature `scheduling`, suppressed when `notifications` is off) for account
holders and an email (`platform.send_email`, idempotent per class + start + student) for everyone on the roster.
Students RSVP ("Going" / "Can't make it"); a reschedule resets replies to "Awaiting reply".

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
| `#classes` — "Record by link", "Upload a recording" | — | Gap: owned by `recording` (needs a classes-page actions contribution point; see platform requests) |
| Schedule-a-class modal — batch → subject → chapter → topics, title, date/time/duration, link with platform detection, invite students, calendar invites, class context | dialog | Done (+ weekly repeat, live clash check) |
| `#scheduled-details` — header, Details & invites (invites with replies, Invite more, joining details, bot note) | `/teach/classes/[id]` | Done. "Pre-class material" / "Assignments for this class" cards belong to content/assignments tabs. "Start class now (demo)" not built (demo only). |
| Class page tabs (Summary, Action items, Attendance, Content, Q&A, AI context) | tab registry | Shell done; tabs come from other features |
| `#calendar` — Today ‹ ›, Month / Week / Agenda, batch + subject filters, legend, planned rows, click empty day / hour to schedule | `/teach/calendar` | Done. Assignment deadlines on the calendar: gap (assignments has no calendar contribution point) |
| Student home "Your classes" | widget | Done (the only classes block on /learn; "Live now" badge for classes in progress) |
| Student class page header + overview (join, RSVP) | `/learn/classes/[id]` | Done; progress meter ("n of m done") belongs to assignments/content |
| Student calendar | `/learn/calendar` | Done |
