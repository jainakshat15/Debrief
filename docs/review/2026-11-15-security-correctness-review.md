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

(Updated by the fix agent; in progress.)

1. Fixed — `recording.schedule-bot` / `recording.webhook` / new `recording.sweep-bots` are `alwaysRun` (only bot
   creation is gated); scheduling always queues the bot sync on cancel/reschedule/link change (as the class's
   teacher); turning recording off at platform/institute/teacher level, removing a teacher, suspending a user or
   institute queue a sweep; the 15-min reconcile sweeps too. Tests: `recording/bot-cleanup.integration.test.ts`.
2. Fixed — runner skips jobs with `teacherId`+`orgId` when the teacher lost access (`teacherHasAccess`: active
   teacher membership, user not disabled, org not suspended); `isFeatureEnabledFor` includes it; `notify` drops
   recipients who aren't active members and sends nothing for a teacher without access. Tests: `lib/jobs/jobs.test.ts`
   "skips work for teachers who lost access…", `lib/platform.test.ts` "notify: who still gets notifications".
3. Fixed — `inviteToInstitute` / `revokeInstituteInvite` forbid admin-role invites unless owner/platform admin.
   Test: `_platform/server/review-fixes.test.ts` "only the owner can invite…".
4. Fixed centrally — `studentSide()` / `studentFeaturesFor().features` is empty when the teacher's portal is off
   (`deliverable` keeps email-only delivery), so every student read, `requireStudentFeature`, the student context,
   bell visibility and `notify(audience:'student')` enforce the per-teacher portal. Tests: `resolve.test.ts`,
   `lib/platform.test.ts` "student notifications need the teacher's student portal on", `platform.test.ts`.
5. Fixed — `endEnrollment()` (lib/tenancy) withdraws invites to the batch's upcoming classes (unless another active
   batch covers the class); used by leave and remove. Test: `review-fixes.test.ts` "a student who leaves…".
6. Fixed — quiz grades are filtered by `quizItemsWithVisibleResults` in "My marks" and the student home. Test:
   `quizzes/results-visibility.integration.test.ts`.
7. Fixed — `safeNext` rejects control chars/whitespace/backslashes and resolves with `new URL`, same origin only.
   Test: `safe-next.test.ts`.
8. Fixed — webhook route has no `feature`; the job re-checks per class teacher. Test:
   `recording/webhook-order.integration.test.ts` "accepted while recording is in beta".
9. Fixed — `in_call_recording` after a call_ended-inferred failure, or `done` with recording evidence in history,
   recovers to processing and imports. Tests: `webhook-order.integration.test.ts`.
13. Fixed — `after_due` reveals once the quiz is closed for everyone (`revealAt`: teacher closed it or every share's
   close date passed); per-question timers send unreached questions without content (`advanceQuestion` returns the
   next one). Tests: `results-visibility.integration.test.ts`.
