# Notifications (`notifications`)

The bell with unread count and popover, the notifications page, per-type preferences (in-app / email now), a daily
digest email, and the delivery helper every feature uses. Built on the platform `notify()` (`@/lib/notifications`).

## Shell slot (for agent P)

```tsx
import { Suspense } from 'react';
import { NotificationsBell } from '@/features/notifications';

<AppShell notifications={<Suspense><NotificationsBell audience="teacher" /></Suspense>} … />   // teach/layout.tsx
<AppShell notifications={<Suspense><NotificationsBell audience="student" /></Suspense>} … />   // learn/layout.tsx
```

`NotificationsBell` is an async **server component**: it renders `<NotificationBell>` from `@/components/shell` with a
live unread badge (polls `GET /api/notifications/bell` every 30 s while visible) and the popover content, or `null`
when signed out or `notifications` is off for the viewer (teachers: active workspace; students: all their teachers).
If a shell wants to own the bell button, `NotificationBellContent` (client) is the popover body on its own:
`{ snapshot: { unread, items, total }, pageHref, onRead(id), onReadAll(), onNavigate? }`; `NotificationBellLive`
is the client bell with polling. All three are exported from `src/features/notifications/index.ts`.

## Sending notifications (for other features)

```ts
import { notifyUsers } from '@/features/notifications';
await notifyUsers({ feature: 'assignments', type: 'assignments.submitted', orgId, teacherId, audience: 'teacher',
  userIds: [teacherId], title: '3 submissions to grade: Graph basics', body: 'Aarav, Sneha, Kabir', href: '/teach/grading',
  dedupeKey: assignmentId });
```

- Gating is the platform's: nothing is written when the emitting feature (student side for students) or
  `notifications` is off for the owning teacher.
- Preferences: in-app row for people who keep the type on, instant email for people who chose "Email now", nothing for
  people who turned both off. `dedupeKey` skips people who still have an unread notification with the same key.
- `teacherId` and `audience` are stored in `data`, so the bell can hide the notification later.
- To reach **students** use `deliverToStudents()` from `@/features/student_portal` (portal on → in-app + email per
  preferences; portal off or no account → email only).
- Register new types in `catalog.ts` (label, category, one-click action label, icon, tone, default email).

## What is shown

`server/inbox.ts`: newest 300 rows, minus dismissed rows, minus types the person turned off in-app, minus rows whose
feature (or `notifications`) is **now off** for the owning teacher (the teacher themself; for students the teacher in
`data`, else any of their teachers in that workspace). Turning the feature back on shows them again.

Categories (page tabs): teacher All · Unread · Classes · Grading · Students · Messages; student All · Unread ·
Classes · Work · Study material · Messages. Groups: Today / Earlier (viewer's time zone).

## Preferences and digest

- `notification_preferences (user_id, type, in_app, email)` — `type` may be a feature key to cover all its types;
  exact type > feature > the type's default (`resolveDelivery`, unit-tested).
- `notification_settings (user_id, daily_digest, last_digest_at)` — digest on by default.
- `notifications.daily_digest` job (`defineJob({ feature: 'notifications' })`): at 18:00 Asia/Kolkata it emails each
  person one summary of their unread, not-yet-emailed, visible notifications of the last 24 h ("2 messages · 1 grading
  update", plus the latest titles), skipping people with the digest off and types they get instant email for, then
  marks those rows `emailed_at`. There is no cron scheduler for feature jobs yet, so the job re-enqueues itself for the
  next day (dedupe key per day); it is also (re)scheduled from the seed, the notifications page and turning the digest on.
- Email templates per type: instant emails use the platform `notification` template with the type's action label
  ("Grade now", "Review class", "Reply"); the digest uses the same template (one paragraph — see platform requests).

## Routes

| Route | What |
|---|---|
| `/teach/notifications`, `/learn/notifications` | page: tabs with counts, Today/Earlier, one-click action, Mark as read, Dismiss, "N dismissed · Show them again", Mark all as read, Notification settings (#preferences) |
| `GET /api/notifications/bell` | `{ unread, items (6, unread first), total }` (`auth: user`, `feature: notifications`) |
| teacher settings section | `settingsSections` → the same preferences form |

Actions: `markNotificationsReadAction` (ids or `'all'`), `dismissNotificationAction`, `restoreDismissedAction`,
`savePreferenceAction`, `saveDailyDigestAction` — all only touch the caller's rows.

Tests (`notifications.test.ts`): preference resolution, digest grouping and schedule, delivery per preference, dedupe,
hidden when the feature is off (teacher and student, platform and teacher level) and shown again when on, own-rows-only
actions, actions blocked when off at the platform, digest sends once per person and respects the opt-out.

## Prototype parity (`admin.html#notifications`, `#notifications-open`)

| Prototype | Route | Status |
|---|---|---|
| Bell with badge (9+), popover: Notifications + Mark all as read / All caught up, newest 6 unread first, action buttons, Mark as read, "See all notifications (N)" | shell slot `NotificationsBell` | done (rendered by P's shell) |
| Page: title + description, Mark all as read, tabs with counts, Today / Earlier, Dismiss, "N dismissed · Show them again" | `/teach/notifications` | done |
| Student notifications | `/learn/notifications` | done (prototype has none; same component) |
| Notifications computed live from data (start class, invites, attendance, quiz results) | – | by design notifications are emitted by the owning features via `notifyUsers`; types are registered in the catalog |
| Preferences, digest | page section + settings section | done (not in prototype) |
