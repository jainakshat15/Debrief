# Messages (`messaging`)

Teacher ↔ student messaging: 1:1 chats, group chats a teacher starts, a chat per batch and a chat per class. Unread
counts, read receipts ("Seen" / "Seen by 3 of 8"), attachments, links to classes (moment chips "▶ 24:40 · Graphs"),
search, mute, archive, moderation and a "Waiting for your reply" dashboard counter.

## Who can talk to whom

| Kind | Members | Who posts | Notes |
|---|---|---|---|
| `direct` | one teacher + one student (explicit members) | both | `directKey` = sorted user ids, unique per workspace; reused when opened again |
| `group` | the teacher who made it + students they picked | everyone in it | teachers add/remove people and rename |
| `batch` | the batch's teachers + every actively enrolled student with an account | everyone, or teachers only when **announcement-only** | follows the batch: students who join later are in, students who leave lose access |
| `class` | the host teacher + students of the class's batches | everyone | created automatically for ready/scheduled classes of the last 60 days (as in the prototype) |

Rules (pure, `server/rules.ts`, unit-tested): students start direct chats **only with a teacher who teaches them**
(never with another student); students can't read chats they aren't in (other students' DMs, other batches) — those are
`NOT_FOUND`; authors delete their own messages; teachers can delete any message in batch / class / group chats
(moderation; the body and files are wiped); sending is rate limited to 20 messages a minute per person (`RATE_LIMITED`
with `retry-after`); messages ≤ 4000 characters and ≤ 5 attachments.

## Data (`src/db/schema/messaging.ts`)

- `conversations` + `teacher_id` (the teacher whose features gate the chat), `announcement_only`; unique
  `(batch_id, teacher_id)` for batch chats, unique `class_id` for class chats.
- `conversation_members` holds read state (`last_read_at`, `joined_at`), `muted_at`, `archived_at`. For batch and class
  chats membership is computed from enrollments (`participantsOf`) and member rows are synced when someone opens or
  posts; a new member's unread count starts at the time they joined the batch.
- `messages` + `file_ids` (attachments), `ref_type`/`ref_id` (link to a class), `deleted_by_id`.
- Unread = messages after `coalesce(last_read_at, joined_at)`, not deleted, not your own. Muted and archived chats
  don't count towards the total.

## Near-real-time: short polling (decision)

The open messenger calls `GET /api/messaging/poll?as=teacher|student&c=<conversation>&after=<last message time>&read=1`
every **4 s while the tab is visible** (paused when hidden, immediate refresh on focus, exponential back-off on errors
up to 60 s). One round trip returns the chat list with unread counts, new messages in the open chat and its read
receipts, and marks the open chat read. The bell polls `GET /api/notifications/bell` every 30 s.

Why polling and not SSE: on Vercel a streaming function is billed for its whole lifetime and is cut at the function
max duration, so SSE means reconnect loops and idle cost per open tab; behind Docker it needs proxy buffering turned off.
Polling is a plain short `defineRoute` request that works identically on Vercel, Docker and PGlite, survives deploys
and flaky networks, and 4 s is "near real time" for classroom messaging. If we ever need instant delivery, swap the
poll for an SSE route fed by Postgres `LISTEN/NOTIFY` (Docker) or a hosted pub/sub (Vercel) behind the same
`PollResult` shape.

## Routes and API

| Route | What |
|---|---|
| `/teach/messages` (`?c=<id>` opens a chat) | teacher messenger (active workspace) |
| `/learn/messages` | student messenger (all workspaces; only teachers with messaging **and** the portal on) |
| `GET /api/messaging/poll` | polling endpoint (`auth: user`, `feature: messaging`) |

Actions (`actions.ts`, all `defineAction({ feature: 'messaging' })`): `sendMessageAction`, `deleteMessageAction`,
`markReadAction`, `setChatFlagsAction` (mute/archive), `messageTeacherAction` (student), `startChatAction` (teacher:
students / whole batch / a class), `renameChatAction`, `setAnnouncementOnlyAction`, `addMembersAction`,
`removeMemberAction`. Shared actions take `as: 'teacher' | 'student'` (the same person can be both).

Attachments use the platform file API (`POST /api/files/upload-url` with `feature: 'messaging'`, `purpose: 'other'`,
presigned PUT, `PATCH` to confirm). `manifest.fileAccess` (`file-access.ts`) lets everyone currently in the chat
download them through `/api/files/[id]`.

## Contributions

- `nav.teacher` / `nav.student`: Messages.
- `dashboardWidgets`: `messaging.waiting-for-reply` (counter: chats whose newest message is from a student, archived
  excluded; links to /teach/messages).
- `studentHomeWidgets`: `messaging.unread-messages` (unread chats on /learn; hidden when no teacher has messaging +
  portal on).
- `fileAccess`: attachments.

## Notifications

Each new message notifies the other people (`messaging.new_message`, one unread notification per chat until it is read
— `dedupeKey` = conversation id; muted members are skipped). Teachers get it through `notifyUsers`; students through
`deliverToStudents` — when the teacher has `student_portal` off, students get the message **by email** instead
(content in the email) and the chat is not available to them in /learn. Opening a chat marks its notifications read.

## Gating

Nav (manifest), pages (`requireFeature` / student union + portal), every action and the poll route (`feature`), the
per-conversation check (`assertConversationFeature`: teacher's effective set; for students the owning teacher's
student side **and** portal), dashboard counter and home widget (re-check per teacher), notifications (feature key),
file access (participants only). Tests: `messaging.test.ts` (rules, unread counts, read receipts, membership,
announcement-only, moderation, rate limit, portal-off email, blocked when off at platform/teacher level, other tenant).

## Prototype parity (`admin.html#messages-*`, `participant.html#messages-*`)

| Prototype | Route | Status |
|---|---|---|
| Messenger: list (New message, search, All/Unread/Students/Batches/Classes/Groups, kind tags, muted, unread badge, archived link) | `/teach/messages`, `/learn/messages` | done |
| Conversation: header (title, subtitle, Open class, details), day separators, bubbles (own accent, teacher tinted with Teacher pill, names in group chats, grouping within 10 min), intro notes, moment chips, composer (Enter / Shift+Enter) | same | done (+ attachments, read receipts, delete) |
| Chat details drawer: rename, belongs to, members (add/remove in groups), mute, archive | same | done (+ announcement-only for batches) |
| New message: Students (one = direct, several = group with name) / Whole batch / A class; student "Message a teacher" | same | done |
| Phone: list and chat as two screens with back button; details full screen | same | done |
| Class chat shows class Q&A and recording comments as cards | class chats (`ConversationDetail.cards` from class_qa's `classChatCards`, rendered with `ClassChatCardView`) | done when `class_qa` is on (optional integration) |
| Deep links `#messages-sneha` etc. | `?c=<conversationId>` | done |
