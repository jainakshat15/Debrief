# Plan 09 — Messages, notifications, student portal (agent M)

Features: `messaging`, `notifications`, `student_portal`. Prototype references: `teacher/50-messages.js`,
`teacher/14-notifications.js`, `core/50-messages.js`, `student/55-messages.js`, `student/10-home.js`,
`student/00-shell.js`, `css/messages.css`, `css/notifications.css`.

## messaging
- Conversations: teacher ↔ student (1:1) and batch conversations (teacher posts, students reply; teacher can make a
  batch thread announcement-only). Unread counts, read receipts, attachments (S3), links to classes/content, search.
- Near-real-time: polling with `revalidate`/SWR-style refresh every few seconds while open, or SSE route
  (`defineRoute`) — pick one that works on Vercel and Docker; document it.
- "Waiting for your reply" counter contribution for the dashboard. Students can only message their teachers.
- Moderation basics: teacher can delete a message in their batch thread; rate limit sending.

## notifications
- `lib/notifications.notify()` exists (platform). Build the UI: bell with unread count and popover list (grouped by
  day), one-click actions (e.g. "Grade", "Review class", "Reply"), mark read/all read, notifications page,
  preferences per type (in-app/email), daily digest email job, email templates per type. Respect the owning feature's
  gating (a notification of a feature that is now off is hidden).

## student_portal
- `/learn` home: what's due (assignments, quizzes), upcoming classes, latest summaries, marks so far, batches with
  teacher names (across workspaces), unread messages — each block contributed by the owning feature when on
  (`studentHomeWidgets` in manifests). Empty states that explain what will appear.
- Student settings: profile, notifications, joined batches (leave batch).
- When a teacher turns `student_portal` off, their students can't open that teacher's items in `/learn` and get emails
  instead (shared content links, summaries, assignment notices — through `notify` with email).

## Tests
Conversation membership rules (student can't message other students 1:1, can't read other batch threads), unread
counts, notification gating and preferences, digest grouping, portal widgets hidden when features off, tenant isolation.
