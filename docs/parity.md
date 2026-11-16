# Prototype parity

How the app compares with the clickable prototype (`../prototype/admin.html` = teacher, `participant.html` = student),
screen by screen. Checked on 16 Nov 2026 against a freshly seeded PGlite database (`npm run db:seed`) by screenshotting
every prototype screen (ready-made shots in `../deck/shots`) and the matching app route at 1440 px and 390 px, plus
360 px for overflow. Detailed per-feature checklists live in each `docs/features/<key>.md` ("Prototype parity").

Status: **Matches** (same sections, copy and actions), **Close** (same information and actions, small layout or copy
differences), **Differs** (deliberately different, reason given), **Missing** (not built).

Things that differ everywhere, on purpose:

- **Demo chrome** — the prototype's "Signed in as" switcher, Teacher/Student toggle and Reset button are demo-only.
  The app has real accounts, a workspace switcher and a user menu (theme lives there and in the top bar).
- **Navigation** — the prototype has one flat list (Dashboard, Classes, Plan classes, Calendar, Messages, Content
  library, Assignments, Students, Profile). The app groups the same pages (Teach / Content / Work / Communicate /
  People) because it has more of them (Syllabus, Quizzes, Questions, Batches, Work to grade), and every item comes from
  a feature manifest so a switched-off feature leaves no trace. Count badges match the prototype (Classes, Messages,
  Library, "N to grade", Students). "Profile" is **Settings**.
- **Phone** — bottom tab bar + "More" sheet as in `css/mobile.css`; no page scrolls sideways at 360 or 390 px
  (checked on every route, and asserted by `tests/e2e/a11y-phone.spec.ts`).
- **Dates** — real dates in the viewer's time zone (`Mon, 16 Nov, 2026, 8:00 pm`) instead of the prototype's
  relative demo dates.

## Teacher (`admin.html`)

| Prototype screen (shot / hash) | App route | Status | Remaining gaps and why |
|---|---|---|---|
| Dashboard (`t-dashboard`, `#dashboard`) | `/teach` | Matches | Greeting, status line, four counters with InfoTips, Today & upcoming, Classes to review, Work to grade, Waiting for your reply, Questions on recordings, Students falling behind, How your batches are doing, Class by class (attendance, average score and questions asked per class, with a batch picker), Topics students struggle with, Syllabus covered, Usage · last 30 days all present. Tiles link to real pages instead of scrolling; Usage shows AI spend against the teacher's monthly AI budget instead of credits and school plan limits (there is no credit model). |
| Notifications dropdown / page (`t-notif-dropdown`, `t-notifications`) | bell, `/teach/notifications` | Matches | Filter tabs with counts, Today / Earlier, one-click actions (+ "Open calendar" on class reminders), dismiss/restore. |
| Classes (`t-classes`, `t-classes-past`) | `/teach/classes` | Matches | Classes to review, filters, status chips, Upcoming / Past rows with date block, batch pills, crumb, attended counts, Review class; Record by link and Upload a recording in the header. |
| Schedule / upload / link dialogs (`t-new-*`) | classes header | Matches | Plus weekly repeat and a live clash check. |
| Calendar month / week / agenda (`t-calendar-*`) | `/teach/calendar` | Close | Today ‹ ›, views, batch + subject filters, legend, counts, deadlines, dashed planned rows, click to schedule. Event chips use the tone's soft fill instead of the prototype's per-batch solid bar on deadlines. |
| Planner (`t-planner*`) | `/teach/planner` | Close | Video platform picker (Google Meet / Zoom / Microsoft Teams / Other link) with a per-platform link field checked against the platform; the teacher pastes the link (no Zoom/Meet integration creates links). Per-row "Attach PDF": upload a file or pick a library item; scheduling shares it with the row's students as that class's pre-class content (`content_library` on). |
| Post-class quick review (`t-setup-*`) | class page → Summary (needs review) | Matches | Step 1 "Who and what was this class?" (batches, subject → chapter, topics covered; saved on the class through scheduling), topics (Let AI decide / Check AI's list / My own list), emphasis, sections, content to create, "What we captured". Batches are shown, not changed: they are fixed once a class is scheduled. |
| Class summary + player (`t-summary*`) | class page → Summary | Matches | Player with topic timeline, question and comment markers, "Who talked when" speaker lanes (click to seek; teacher first), Topics / Transcript with per-line comment threads, TL;DR, accordions with signal pills, key moments, before the next class, edit / regenerate / versions / sharing. Seeded classes have no video, so the player shows a transcript replay. |
| Action items (`t-class-actions`) | class page → Action items | Matches | New in this phase: follow-ups ("Only you see these") and student to-dos for everyone or one student, add / tick / remove, sharing state. |
| Attendance (`t-attendance*`, `t-att-tip`) | class page → Attendance | Matches | From the bot's participants, time in class, manual overrides, "N changed by you". |
| Content (`t-class-content`) | class page → Content | Close | Pre-class / after-class content with the Create menu pre-filled. |
| Assign & share (`t-class-share`) | class page → Content + Submissions; summary sharing on Summary | Differs | The prototype's single "Send to students" panel is split by owner: content is shared from the Content tab / library share dialog, the summary from the Summary tab ("Change who sees it"), assignments from Submissions → New assignment. Same actions, three places, because each feature can be switched off on its own. |
| Submissions (`t-class-grades`) | class page → Submissions | Close | KPIs, the class's assignments with hand-in counts and Grade, and the student × item grid: assignments (state, mark, total), the class summary (Read / Not read, `summaries` on) and each item shared for the class (notes, flashcards, practice, files, quizzes: Done / Opened / Not opened, `content_library` on). "Work done" footer with % per column and "Remind N" per assignment before its deadline (once per student per day). |
| Class Q&A (`t-class-qa`) | class page → Questions, `/teach/questions` | Matches | |
| AI context tab on a class | class context field (schedule / edit dialog) | Differs | The per-class layer is a field on the class instead of its own tab; workspace and teacher layers are in Settings → AI context. |
| Scheduled class details (`t-scheduled-content`) | class page → Details & invites | Close | "Start class now" is real: moves the start to now, the recording bot joins straight away (recording on, joinable link) and invited students are told. |
| Content library grid / list / quiz (`t-library*`) | `/teach/library` | Matches | Syllabus tree, filters, grid/list, side drawer, bulk share/move, assignments next to content. |
| Quiz builder (`t-qz-*`) | `/teach/quizzes/new`, `/teach/quizzes/[id]/edit` | Close | Details, timer (whole quiz / per question / both), attempts, question types incl. number and long answer, difficulty, AI drafting by topic share, summary with balance difficulty, preview as a student. Layout of the AI panel sliders is denser. |
| Assignments (`t-assignments`, `t-assign-new`) | `/teach/assignments`, `/new`, `/[id]` | Close | "Draft with AI from this class / these topics" (`ai_content` on; pick practice / written / project) fills title, instructions, marks and a rubric to review. Per-row "Remind" on the tracking page plus "Remind N students"; at most one reminder per student per day. |
| Grading (`t-grading`) | `/teach/grading`, `/teach/grading/[id]` | Matches | |
| Messages (`t-messages*`) | `/teach/messages` | Matches | 1:1, group, batch and class chats, moments from the recording, group info, new message. Class chats also show class Q&A questions and recording comment threads as cards (jump to the moment, reply, mark resolved) when `class_qa` is on. The prototype's "Mark as answer" is the teacher's reply (class Q&A answers come from the teacher). |
| Students (`t-students`, `t-stu-*`) | `/teach/students`, `/teach/batches` | Matches | Add / import students, batch chips, bulk add/remove, invite, edit and new batch. |
| Student profile (`t-student-profile*`) | `/teach/students/[id]` | Matches | KPIs (incl. Action items n / m done), work and marks, topic understanding, score by difficulty, classes, private notes, Action items card (the student's class to-dos and what they ticked off), recent activity, Message / Add to batch / Share something. |
| Profile / settings (`t-profile*`) | `/teach/settings` | Close | Profile, Features and billing, AI quality, AI context (layers: institution brief, notes for all teachers, your context, teaching style, emphasis, tone, language), Notifications, Workspaces, Students falling behind, Account. Theme moved to the user menu; usage/credits are admin-side. Curriculum and batches are their own pages (Syllabus, Batches). |
| Onboarding (`t-onboarding`, `t-ob-*`) | `/teach/onboarding` | Close | About you, features with live price, batches, review. Prototype steps that only demo AI setup are folded into Settings → AI context. |
| Assistant (`t-assistant*`) | launcher on every teacher page | Matches | Answers, plans and proposes actions that run after confirmation, only with tools of enabled features. |

## Student (`participant.html`)

| Prototype screen (shot / hash) | App route | Status | Remaining gaps and why |
|---|---|---|---|
| Home (`s-home`) | `/learn` | Matches | To do / Marks so far / Your batches, Due next (assignments, quizzes and class to-dos with a due date, tickable), Your classes with the "n/m done" bar, New for you, Messages, Latest summaries, Your batches. Laid out as the prototype: wide main column, classes on the side. |
| Class overview (`s-class-overview`) | `/learn/classes/[id]` → Overview | Matches | Overview is the first tab again (prototype order); a ready class still opens on Summary. Header meter "n of m done in this class" (work, summary read, to-dos ticked); "Shared with you" lists the work, the summary (Mark as read) and your to-dos with tick boxes. |
| Class summary (`s-class-summary`, `s-summary-hover`) | class → Summary | Matches | Due-date strip above the player (assignments, content, quizzes and to-dos of the class with due dates), player, topics, transcript with comment threads, key moments, before the next class, your to-dos, "Ask about 0:00". "Mark as watched" is not built (summaries are not graded work in the app). |
| Class content (`s-class-content`) | class → Content, `/learn/content` | Matches | Split pane inside the class page (list with type, due date and done state; the selected item with "Mark as complete"); standalone item pages are kept ("Open full page"). |
| Class Q&A / ask (`s-class-qa`, `s-ask`) | class → Questions, `/learn/questions` | Matches | |
| Quizzes (`s-quiz-intro`, `s-quiz-taking`) | `/learn/quizzes/[id]` (+ take / results) | Matches | Timed per quiz or per question, results by difficulty. |
| Assignments (`s-tasks`, `s-task`) | `/learn/assignments`, `/[id]`, class → Assignments | Matches | Submit text + files, deadlines with extensions, grades and feedback. |
| Marks (`s-marks`) | `/learn/marks` | Matches | |
| Messages (`s-messages*`) | `/learn/messages` | Matches | |
| Attendance, calendar, notifications, settings | `/learn/attendance`, `/learn/calendar`, `/learn/notifications`, `/learn/settings` | Added | Not separate screens in the prototype; built from the same data. |

## Not in the prototype (added)

Admin console (`/admin/*`: features rollout and prices, AI tiers, usage, users, institutes, jobs, audit), institute
console (`/institute/[slug]/*`), sign-up / sign-in / invites, pricing page, Syllabus page, Batches page, Work to grade,
Quiz grading, summary versions and publishing.

## Verification

- Every route above loads with no console errors and no sideways scroll at 1440, 390 and 360 px (scripted sweep).
- axe (WCAG 2.1 A/AA) on the key pages of every role, light and dark: no serious or critical violations
  (`tests/e2e/a11y-phone.spec.ts`).
- Behaviour is covered by the Playwright journeys and the feature matrix (`tests/e2e/*.spec.ts`).
