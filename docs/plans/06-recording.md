# Plan 06 — Recording, attendance, summaries, questions (agent R)

Features: `recording`, `attendance`, `summaries`, `class_qa`. Prototype references: `teacher/32-postclass.js`
(quick review), `teacher/34-attendance.js`, `teacher/35-media-tab.js`, `core/40-media.js` (player, topics,
transcript, comments), `core/61-classes-data.js`, `student/30-summary.js`, `student/50-qa.js`.

## recording (Recall.ai)
- When a class with a meeting link is scheduled and `recording` is on: enqueue `recording.schedule-bot` → Recall
  "create bot" with `join_at` (a few minutes before start), bot name from teacher/workspace settings, recording +
  transcription config per Recall docs. Reschedule/cancel updates/deletes the bot.
- "Record by link" for an ad-hoc meeting (bot joins now). "Upload a recording" (video/audio up to the configured size,
  presigned S3 upload) → transcription through Recall's async transcription or an OpenRouter-compatible path — read
  Recall docs; if Recall can't transcribe uploads, define a `Transcriber` interface and document the choice.
- Webhook handler job `recording.webhook`: bot status changes → class status (`bot_joining`, `recording`,
  `processing`, `failed` with reason: waiting room, denied, meeting not started, …); on done → fetch recording
  + transcript + participants → store (S3 copy of media if retention requires; transcript segments with speaker and
  timestamps; participants with join/leave/talk time) → status `needs_review` → notify teacher.
- Idempotent (webhook_events dedupe), retries, clear failure UI ("The bot was not let in. Try again / upload instead").
- Teacher class tab **Recording**: player, transcript with search and speaker filter, download, bot status timeline.

## attendance
- Computed from participants matched to enrolled students (email match, then name fuzzy match with confidence; teacher
  confirms unmatched), present / late / left early / absent, time in class, talk time; manual overrides marked
  "Set by you" with **Undo my changes**; attendance rate per student and batch; CSV export; notify absent students
  (optional). Student: own attendance history.

## summaries
- **Quick review** after processing (the prototype's after-class review): topics found by AI with three modes —
  **Let AI decide**, **Check AI's list** (edit, map to syllabus topics if `syllabus`), **My own list**; what to
  emphasise; sections to include; content to create now (hand-off to `ai_content` if on) with difficulty; then
  **Write summary and content** → job `summaries.generate` (long transcript chunking, `long_context` task kind,
  teacher's tier, structured output: TL;DR, per-topic summary + key points + timestamps, key moments, follow-ups).
- Class **Summary** tab: video with topic timeline (hover/drag shows topic), topic cards jump to time, edit any text,
  regenerate a section, publish to students (audience), version history.
- Student summary page: video + timeline + topics + key moments; "Ask about this moment" if `class_qa`.

## class_qa
- Students ask a question pinned to a timestamp (and optionally a topic); teacher sees them on the class and in a
  "questions" inbox (feeds dashboard "Waiting for your reply"); answers notify the student; other students see
  answered questions if the teacher marks them public. AI suggested answer from transcript context (teacher edits).

## Assistant tools
Read: class status, recording/transcript search ("what did I say about Dijkstra?"), attendance of a class/student,
unanswered questions. Actions: send bot to a link now, mark attendance, regenerate summary, publish summary, answer
a question.

## Tests
Webhook signature (valid/invalid/replay), status machine transitions and illegal transitions, duplicate webhook
delivery, participant matching, transcript chunking, summary generation with fake AI, gating for each of the four
features (e.g. `attendance` off → no attendance computed, tab hidden), tenant isolation, student can only see published
summaries of their batches.
