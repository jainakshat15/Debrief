# Student portal (`student_portal`)

The `/learn` app's home and the rule for how teachers reach students. When a teacher has `student_portal` on, their
students see that teacher's items in /learn; when it is off, the students get **emails instead** (and the teacher's
items don't appear in /learn at all).

## Student home (`/learn`)

"Hi Sneha · Everything your teachers shared with you, with deadlines and marks." Then the `studentHomeWidgets`
contributions of the features the student's teachers have on (the union, `getContributions(ctx.features,
'studentHomeWidgets')`), sorted by `order`, in a 1.55 : 1 grid (one column ≤ 900px). When none of the student's
teachers has the portal on, the page says everything arrives by email.

Built-in blocks (each re-checks its feature **per teacher** and returns `null` when no teacher has it on):

| id | order | Feature(s) | Shows |
|---|---|---|---|
| `student_portal.overview` (full width) | 0 | assignments / quizzes (To do, Marks so far); core (Your batches) | KPI tiles with InfoTips |
| `student_portal.due-next` | 10 | assignments, quizzes | assignments not handed in + quizzes not attempted, soonest first, overdue / marks badges |
| `student_portal.your-classes` | 11 | scheduling | upcoming classes (next 14 days, live badge, join link), then recent classes (30 days) with batch and teacher |
| `messaging.unread-messages` | 25 | messaging | chats with unread messages |
| `student_portal.latest-summaries` | 30 | summaries | newest reviewed class summaries (tl;dr) |
| `student_portal.your-batches` (full width) | 90 | core | batches with teacher names across workspaces, "By email" badge where the teacher has the portal off, Leave batch |

### Widget contract (for other features)

```ts
studentHomeWidgets: [{ id: '<feature>.<block>', order: 40, load: () => import('./my-block.contribution') }]
```

- The component is an async **server component** `({ userId, studentIds }: StudentHomeWidgetProps)`. Load the student
  with `getStudentContext()` (request-cached).
- Scope data to `await portalOwners(ctx, '<your feature>')` from `@/features/student_portal` — the (teacher, workspace)
  pairs where your feature's student side **and** the portal are on — and to the student's roster ids / batches.
  Return `null` when that list is empty (the block disappears).
- Render one `Card` (add `className="md:col-span-2"` for full width), with an `EmptyState` that says what will appear,
  and `data-widget="<id>"`.
- Order slots used: 0 overview, 10 due, 11 classes, 25 messages, 30 summaries, 90 batches. Placeholders already
  registered by other features (`scheduling.upcoming-classes` 10, `assignments.work-due` 20, `content_library.new-for-you`
  30, `quizzes.quizzes-to-take` 40) currently render nothing; see "Integration notes".

## Delivery: `deliverToStudents()`

```ts
import { deliverToStudents } from '@/features/student_portal';
await deliverToStudents({ feature: 'summaries', type: 'summaries.shared', orgId, teacherId, studentIds,
  title: 'Graphs II summary is ready', href: `/learn/classes/${id}`, emailBody: summary.tldr });
```

| Teacher has… | Student with account | Student on roster only |
|---|---|---|
| feature student side off | nothing | nothing |
| portal on | in-app + email per preferences (`notifyUsers`) | email (`emailBody`) |
| portal off | email with the content (`emailBody`), no /learn link | email |

Emails for portal-off/no-account students go through the platform `platform.send_email` job (they don't depend on the
`notifications` feature, because they are the delivery channel itself).

## Other

- Leave batch (`leaveBatchAction`, `auth: student`, `feature: student_portal`): marks the enrollment removed.
- Page guard (`guardPage`): signed out → `/sign-in?next=…`, feature off → `FeatureOffState`, no access → empty state.
- Student settings (profile, notifications, joined batches) live in P's `/learn/settings`; the notification preferences
  are also on `/learn/notifications` (#preferences) and leaving a batch is on the home page.

Tests (`student_portal.test.ts`): blocks show the right data, each block empty when its feature is off (and everything
off when the portal is off), registry offers only effective features' widgets, other workspace's items never shown,
leave batch (and blocked when off at the platform), delivery modes (portal / email-only / suppressed).

## Integration notes

`scheduling.upcoming-classes` and `assignments.work-due` / `quizzes.quizzes-to-take` placeholders cover the same ground
as `student_portal.your-classes` / `student_portal.due-next`. If agents C/W/K ship real blocks there, remove the
matching `student_portal` entry from the manifest (or drop theirs) so the home doesn't show a block twice.

## Prototype parity (`participant.html#home`)

| Prototype | Route | Status |
|---|---|---|
| "Hi Aarav" + description | `/learn` | done |
| KPIs: To do (overdue), Marks so far (earned / possible, meter), Your batches (chips) with InfoTips | same | done (marks shown as %, no bar) |
| Due next list with due / marks chips, "You're all caught up" | same | done (assignments + quizzes; class action items are agent R's) |
| Your classes: date chip (Upcoming), title, batch pills, subject › chapter, teacher, done progress | same | done except subject path and per-class done progress |
| Messages, latest summaries, batches across workspaces | same | added (plan 09) |
