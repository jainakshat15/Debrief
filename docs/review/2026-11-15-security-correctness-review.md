# Security and correctness review — 2026-11-15

Independent read-only review of master after phase 3. Findings ranked by severity. Status of each fix is tracked at
the end of this file.

## Critical / High

1. **Recording off / class cancelled leaves the Recall bot scheduled.** `scheduleBotJob` is gated on `recording`, so
   the runner skips it when the feature is off and `reconcileScheduledBot`'s "feature off → removeBot" branch never
   runs; `syncRecordingBots` (scheduling) returns early when recording is off. Bots join cancelled/moved/feature-off
   classes and record students. Fix: removal path must run regardless of the feature (only creation gated); always
   enqueue on cancel/reschedule; when recording turns off at any level, sweep and delete pending bots.
2. **Background work continues for teachers who lost access / disabled users / suspended institutes.** Runner and
   `isFeatureEnabledFor` don't check membership, `users.disabledAt`, `organizations.status`. Bots, summaries, AI
   content still run (and bill the budget); `notify()` emails ex-members. Fix: runner resolves access when
   `teacherId`+`orgId` are set (skip on FORBIDDEN); `notify` drops recipients who are no longer active members.
3. **Non-owner institute admin can mint admins via invites** (`_platform/actions/institute.ts` inviteMembersAction,
   `server/invites.ts` inviteToInstitute accept `role: 'admin'` without checking `ctx.role`). Fix: forbid unless owner
   (or platform admin); test.
4. **`student_portal` not enforced per teacher**: `studentSide()` ignores portal; `/learn` blocks only if *no*
   teacher has portal on; `listStudentClasses`, `loadStudentClassRow`, `loadStudentClass`, `getMyAttendance`,
   `studentCalendarEvents`, bell visibility, and direct `notify(audience:'student')` in scheduling fanOut /
   classReminderJob / notifyAbsentStudents skip the per-teacher portal check. Fix: a helper requiring `portal` per
   owning teacher on every student read; route student notifications through `deliverToStudents`.
5. **Students who leave a batch keep access to its future classes** (access via `class_invites` alone; invites for
   series never removed; `leaveBatch` only marks enrollment removed; reminders go to all invitees). Fix: void future
   invites when an enrollment ends, or require an active enrollment for batch-derived invites.
6. **Quiz scores visible when results are hidden** (`syncGrade` writes grades regardless of `showResults`;
   `studentMarks` and student home read them). Fix: filter by `resultsVisible(...)` or write grade only when visible.
7. **Open redirect after sign-in**: `safe-next.ts` only rejects `//` and `/\`; `/%09/evil.com` escapes. Fix: parse
   with `new URL(next, base)`, require same origin, reject control chars and backslashes.

## Medium

8. Recall webhook route uses `feature: 'recording'` with no user/org → 403 for every webhook while recording is in
   **beta**. Fix: drop `feature` from the route (job re-checks per teacher) or only block when `off`.
9. Out-of-order webhooks: `call_ended`/`done` before `in_call_recording` marks the recording failed and may never
   import. Fix: use status history evidence; enqueue import when `done` arrives for a failed recording with evidence.
10. Regenerating a published summary hides it from students (status `generating`) or leaves it `failed`; no
    concurrency guard. Fix: serve last published snapshot; restore `ready` on failure; conditional update.
11. `ai_content` `topicMaterial` reads other teachers' class topics in the same org. Fix: filter by teacher (or
    published).
12. Cross-feature leaks when features are off: transcripts/summaries used by ai_content without `recording` /
    `summaries`; syllabus names/pickers shown when `syllabus` off (summaries, content_library, assignments page);
    difficulty shown when off (assignment list, student WorkChips; `saveQuiz` accepts it); messaging attachments
    downloadable after `messaging` off.
13. Quiz integrity: `after_due` reveal per student's own share date leaks answer key across batches (plausible);
    per-question timers send all questions upfront.
14. Dashboard "Waiting for your reply" uses stale `conversation_members` (removed teachers, other teachers'
    messages, ignores `joinedAt`). Fix: reuse messaging's `waitingForReply`.
15. Co-teacher of any one batch can write attendance for the whole class; `notifyAbsentStudents` has no dedupe.
16. Races / wrong actor: `setClassStatus` without compare-and-set (webhook can overwrite cancelled); admin editing
    another teacher's class uses the admin's features/teacherId for bot sync and clash checks; assistant reschedule
    uses teacher zone not class zone; planner `schedulePlan` double submit (plausible); `submitWork` vs `writeGrade`
    race (plausible).
17. Email-only delivery idempotency key identical for every message in a conversation (`deliver.ts:121`) → Resend 409
    after the first (plausible). Fix: include message id.
18. Admin password-reset `redirectTo` uses `/reset` (route is `/reset-password`).
19. Removed student can rejoin immediately via the still-active batch share link.
20. Aborted assistant streams metered with zero cost (plausible) → budget undercount.

## Low

- Better Auth `timeZone` input not validated (invalid zone crashes `Intl.DateTimeFormat`).
- Money rounding (1.005 rounds down; unlimited decimals in `zRupees`); admin per-teacher price includes platform-off features.
- Lowering assignment marks after grading shows "18 / 10"; `bulkGrade` partial save then throw.
- Attendance minutes double-counted for a student on two devices.
- Missing ownership checks on referenced ids: assignment `classId`, `shareItems` `classId`, `askQuestion`
  `classTopicId`, `startGeneration` ids, message `moment` class id, syllabus `batchCoverage`/`assertBatches`.
- `content_library/file-access.ts` doesn't require the owner still teaches the student; counts archived batches.
- Daily digest fixed 18:00 IST for everyone, rolling window loses items on a missed run; assignment reminders ignore
  extensions and use the default zone.
- Markdown `safeUrl` allows `/\evil.com` as a relative link (cosmetic).

## Checked and solid

Recall webhook signature verification and idempotency; assistant confirm path (ownership, atomic claim, re-check,
re-validation); Markdown/HTML rendering; file uploads and access; cron secret, job claiming, reaper, schedule dedupe;
AI calls all through the gateway with the budget guard; auth fields, invites, admin actions, workspace cookie, proxy
header, log redaction; messaging membership; private notes; quiz attempt deadlines; owner scoping in assignments and
quizzes; student content and summaries visibility; class_qa visibility; institute member management.

## Fix status

(Updated by the fix agent, phase 4. "Test" names the regression test file and case.)

1. **Fixed.** `recording.schedule-bot`, `recording.webhook` and the new `recording.sweep-bots` are `alwaysRun` (only bot
   creation / webhook processing re-check `recording` + access for the class's teacher); scheduling always queues the
   bot sync on cancel, reschedule and a changed meeting link (as the class's teacher); turning recording/scheduling off
   on the platform, in an institute policy or in a teacher's selection, removing a teacher, and suspending a user or
   institute queue a sweep (`_platform` `sweepAfterAccessChange`); the 15-min reconcile sweeps too. Test:
   `recording/bot-cleanup.integration.test.ts` (cancel with recording off, reschedule, settings, platform, institute
   policy + member removal, disabled teacher).
2. **Fixed.** Runner skips any job with `teacherId`+`orgId` once `teacherHasAccess` fails (active teacher membership,
   user not disabled, org not suspended) → `skipped` / `no_access`; `isFeatureEnabledFor` includes the check; `notify`
   sends nothing for a teacher without access and drops recipients who aren't active members (student membership for
   student recipients, not disabled, org not suspended). Tests: `lib/jobs/jobs.test.ts` "skips work for teachers who
   lost access…", `lib/platform.test.ts` "notify: who still gets notifications".
3. **Fixed.** `inviteToInstitute` / `revokeInstituteInvite` refuse admin-role invites unless owner or platform admin.
   Test: `_platform/server/review-fixes.test.ts` "only the owner can invite (or revoke an invite for) an admin".
4. **Fixed centrally.** `studentSide()` / `studentFeaturesFor().features` is empty when the owning teacher's
   `student_portal` is off (new `deliverable` keeps email-only delivery), so every student read that checks it
   (classes, calendar, attendance, files, bell, `requireStudentFeature`, the student context) and
   `notify(audience:'student')` enforce the per-teacher portal; `notifyAbsentStudents` goes through
   `deliverToStudents`, and so does the class reminder job (email only for the day-before reminder when the portal is
   off). Scheduling's invite fan-out keeps its own roster email; its in-app part is suppressed by `notify`. Tests:
   `scheduling/server/reminders.test.ts`,
   `lib/features/resolve.test.ts`, `lib/platform.test.ts` "student notifications need the teacher's student portal on",
   `_platform/server/platform.test.ts` "a student enrolled by a teacher sees no portal when it is off".
5. **Fixed.** `endEnrollment()` (lib/tenancy) ends the enrollment and withdraws invites to the batch's upcoming
   classes unless another active batch of the student covers the class; used by leave and remove. Test:
   `review-fixes.test.ts` "a student who leaves (or is removed) loses the batch's upcoming classes…".
6. **Fixed.** Quiz grades are filtered with `quizItemsWithVisibleResults` in "My marks" and the student home. Test:
   `quizzes/results-visibility.integration.test.ts`.
7. **Fixed.** `safeNext` rejects control characters/whitespace/backslashes, resolves with `new URL` and requires the
   same origin. Test: `_platform/components/auth/safe-next.test.ts`.
8. **Fixed.** No route-level `feature`; the route refuses only when recording is platform-`off`, the job re-checks the
   class's teacher (beta works). Test: `recording/webhook-order.integration.test.ts` "accepted while recording is in
   beta".
9. **Fixed.** `in_call_recording` arriving after a call_ended/done-inferred failure, or `done` with recording evidence
   in the history, recovers the recording to processing and imports it (a real `fatal` is not recovered). Tests:
   `webhook-order.integration.test.ts`.
10. **Fixed.** Students keep seeing a published summary while it regenerates (runs write in one transaction); a failed
    regeneration returns to `ready` with the error noted; `regenerate` is compare-and-set. Test:
    `summaries.integration.test.ts` "regenerating a published summary".
11. **Fixed.** `topicMaterial` only reads the teacher's own classes' topic notes. Test:
    `assignments/cross-feature-gating.integration.test.ts` "ai_content: topic material…".
12. **Fixed.** AI material reads transcripts only with `recording`, summaries/topic notes only with `summaries`,
    syllabus only with `syllabus`; `loadSyllabusTree` is empty with `syllabus` off (pickers hidden); content items,
    summaries topic views and student items drop syllabus names when off; assignments strip difficulty/topics per
    viewer (`withVisibleIntegrations`) for teacher lists/detail and students; `saveQuiz` ignores difficulty while off
    (keeps existing levels); messaging attachments need messaging on for the conversation's teacher. Tests:
    `cross-feature-gating.integration.test.ts`, `messaging/messaging.test.ts` "attachments (review #12)".
13. **Fixed.** `after_due` reveals once the quiz is closed for everyone (`revealAt`: closed by the teacher or every
    active share's close date passed); with per-question timers, unreached questions are sent without prompt/options/hint
    and `advanceQuestion` returns the next one (runner keeps them in state). Test: `results-visibility.integration.test.ts`.
14. **Fixed.** Dashboard "Waiting for your reply" uses messaging's `waitingForReply` (current batch teachers, class
    owner, newest message from a student); unread = messages since the teacher last wrote. Test:
    `dashboard.integration.test.ts` "waiting for your reply…" (stale batch member row).
15. **Fixed.** Co-teachers can change attendance (status, note, mark all, undo, link participant, notify) only for
    students in the class's batches they teach; absent notices go through `deliverToStudents` with a per-class dedupe
    key. Tests: `attendance.integration.test.ts` "notifies absent students…" (twice → once), "a co-teacher of one
    batch…".
16. **Fixed:** `setClassStatus` is compare-and-set; admin reschedule syncs the bot and checks clashes as the class's
    teacher in the class's zone; the assistant reschedule passes the teacher's zone; `schedulePlan` locks plan rows
    (`FOR UPDATE`, skip already scheduled); `writeGrade` and `submitWork` are compare-and-set on the submission.
    Test: `bot-cleanup.integration.test.ts` "acting on a colleague's class" (concurrency paths aren't race-tested).
17. **Fixed.** `deliverToStudents` takes `emailKey`; messaging passes the message id, so each message has its own
    idempotency key. Test: `student_portal/deliver.integration.test.ts`.
18. **Fixed.** Admin reset uses `/reset-password`. Test: `_admin/admin.test.ts` "admin password reset".
19. **Fixed.** A shared batch link can't undo a removal (removed enrollment or archived roster entry → FORBIDDEN; an
    addressed email invite still works). Test: `review-fixes.test.ts` "a removed student can't rejoin…".
20. **Fixed.** A stream that stops before usage arrives is metered with estimated tokens (~4 chars/token) and a cost
    from the model's recent cost per token. Test: `lib/ai/ai.test.ts` "aborted streams".

Low:

- Time zone validation — **fixed** (`validator: zTimeZone` on the Better Auth field). Test: `lib/auth/time-zone.test.ts`.
- Money rounding — **fixed** (`rupeesToPaise` rounds on the decimal; admin prices take at most two decimals);
  per-teacher price — **fixed** (`teacherMonthlyCost` ignores platform-off features, matching the admin SQL). Tests:
  `lib/utils.test.ts`, `_admin/admin.test.ts` "billing consistency".
- `content_library/file-access.ts` — **fixed** (owner must still teach the student; archived batches don't count).
  Test: `content_library/file-access.integration.test.ts`.
- Markdown `safeUrl` — **fixed** (backslashes and control characters rejected). Test: `components/ui/markdown.test.tsx`.
- Lowering marks after grading ("18 / 10"), `bulkGrade` partial save — **deferred** (needs a product decision on
  regrading or capping; UI work).
- Attendance minutes double-counted across two devices — **deferred** (needs interval merging in `computeAttendance`).
- Missing ownership checks on referenced ids (assignment `classId`, `shareItems` `classId`, `askQuestion`
  `classTopicId`, `startGeneration` ids, message `moment` class id, syllabus `batchCoverage`/`assertBatches`) —
  **deferred** (each is org-scoped already, so no cross-tenant leak; teacher-level ownership to be added per feature).
- Daily digest fixed 18:00 IST / rolling window; assignment reminders ignoring extensions and zone — **deferred**
  (scheduling redesign: per-user zone schedules and a high-water mark).
