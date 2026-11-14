# Student portal (`student_portal`)

The `/learn` app's home and the rule for how teachers reach students. When a teacher has `student_portal` on, their
students see that teacher's items in /learn; when it is off, the students get **emails instead** (and the teacher's
items don't appear in /learn at all).

## Student home (`/learn`)

"Hi Sneha · Everything your teachers shared with you, with deadlines and marks." Then the `studentHomeWidgets`
contributions of the features the student's teachers have on (the union, `getContributions(ctx.features,
'studentHomeWidgets')`), sorted by `order`, in a 1.55 : 1 grid (one column ≤ 900px). When none of the student's
teachers has the portal on, the page says everything arrives by email.

**One block per concept.** Every block on the home comes from exactly one contribution (the prototype's home is
"Due next" on the left and "Your classes" on the right, under the KPI row). Each block re-checks its feature **per
teacher** — the feature's student side **and** the portal (`portalOwners`) — and returns `null` when no teacher has
both on:

| id | order | Owner · feature(s) | Shows |
|---|---|---|---|
| `student_portal.overview` (full width) | 0 | student_portal · assignments / quizzes (To do, Marks so far); core (Your batches) | KPI tiles with InfoTips; "To do" is the same list as "Due next" |
| `student_portal.due-next` | 10 | student_portal · assignments, quizzes | the **only** work block: assignments not handed in or sent back for a redo (with the student's extended deadline) + quizzes not taken yet or in progress (resume link), soonest first; badges: overdue / due, marks, "Redo requested", "In progress". Assignments only from teachers with `assignments` on, quizzes only from teachers with `quizzes` on |
| `scheduling.upcoming-classes` | 11 | scheduling | "Your classes": live then upcoming classes (soonest first, up to 3), then the latest past ones (5 in all): when (Live now / Upcoming), title, batch chips, subject › chapter, teacher, RSVP |
| `content_library.new-for-you` | 20 | content_library | study material shared and not finished (quizzes excluded — they are in "Due next") |
| `messaging.unread-messages` | 25 | messaging | chats with unread messages |
| `student_portal.latest-summaries` | 30 | student_portal · summaries | newest reviewed class summaries (tl;dr) |
| `student_portal.your-batches` (full width) | 90 | core | batches with teacher names across workspaces, "By email" badge where the teacher has the portal off, Leave batch |

`dueWork()` (server/home.ts) is built on the owning features' public APIs — `listStudentWork` from
`@/features/assignments` and `listStudentQuizzes` from `@/features/quizzes` — so their rules (extended deadlines,
closed quizzes, open dates, expired attempts) live in one place; the portal only scopes the rows per teacher. It is
cached per request (`react` `cache`), so the overview and "Due next" share one load.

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
- Order slots used: 0 overview, 10 due, 11 classes, 20 new content, 25 messages, 30 summaries, 90 batches.
- Before adding a block, check the table above: a concept already shown (work due, classes, marks) must not get a
  second block — extend the owner instead.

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

Tests (`student_portal.test.ts`): one block per concept in the registry (no `assignments.work-due`,
`quizzes.quizzes-to-take`, `student_portal.your-classes`), blocks show the right data, "Due next" combines
assignments and quizzes (redo, extended deadline, in-progress resume link, taken quizzes left out) and lists quizzes
only with `quizzes` on / assignments only with `assignments` on / nothing with the portal off, each block empty when
its feature is off (and everything off when the portal is off), other workspace's items never shown, leave batch (and
blocked when off at the platform), delivery modes (portal / email-only / suppressed). "Your classes" selection:
`scheduling/lib/home-classes.test.ts`.

## Integration notes

Deduplicated in phase 3 (status #15/#24/#28): `assignments.work-due` and `quizzes.quizzes-to-take` were removed in
favour of `student_portal.due-next` (the only block gated per teacher + portal and covering both);
`student_portal.your-classes` was removed in favour of `scheduling.upcoming-classes` (richer: subject › chapter,
RSVP, directly invited classes), which now checks the portal per teacher too.

## Prototype parity (`participant.html#home`)

| Prototype | Route | Status |
|---|---|---|
| "Hi Aarav" + description | `/learn` | done |
| KPIs: To do (overdue), Marks so far (earned / possible, meter), Your batches (chips) with InfoTips | same | done (marks shown as %, no bar) |
| Due next list with due / marks chips, "You're all caught up" | same | done (assignments + quizzes; class action items are agent R's) |
| Your classes: date chip (Upcoming), title, batch pills, subject › chapter, teacher, done progress | same (`scheduling.upcoming-classes`) | done except per-class done progress |
| Messages, latest summaries, batches across workspaces | same | added (plan 09) |
