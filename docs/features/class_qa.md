# Questions on the recording (`class_qa`)

Students ask about a moment of a shared class recording; the teacher answers (with an AI-suggested draft), and can
share good answers with the whole class. Depends on `summaries`.

## Flow

- Student: "Ask about 12:34" next to the player (or "Ask about this part" on a topic) on the Summary tab opens a
  composer with an editable time ("Use current time", "Preview"); or "Ask a question" on the Questions tab (no time).
  Allowed once the class is `ready` with the Q&A section on. Questions are private to the teacher by default.
- Teacher: notified (`class_qa.asked`); sees questions on the class's **Questions** tab, as markers on the Summary
  player, per topic ("1 question"), on the dashboard panel and in the **`/teach/questions`** inbox (Waiting for your
  reply · Answered · All; `?q=<id>` highlights one). **Suggest an answer** drafts a reply from the transcript around
  the moment (±2 min, `ai.generateText`, feature `class_qa`); the teacher edits it, optionally ticks "Show this
  question and answer to the class", and sends. The student is notified (`class_qa.answered`). Public visibility can be
  switched later; questions can be marked resolved.
- Students see their own questions and answered questions the teacher made public; never the AI draft.
- `/learn/questions`: the student's questions across their classes.
- **Per-line transcript comments** (Summary tab → Transcript, prototype `core/40-media.js` threads): every line has
  "Comment" / "2 replies"; the thread opens under the line (reply box, delete). Threads are **shared**, as in the
  prototype ("comment on a line to start a thread students can reply to"): the teacher and every student who can see
  the shared summary read and reply. Students can comment only once the summary is published to one of their batches
  (class `ready`, Q&A, recording and summary sections on); private questions stay in "Ask about 12:34". Comments
  show as dots on the player timeline; clicking one opens its thread. Authors delete their own comments, teachers
  any (moderation). Notifications: a student comment → the teacher (`class_qa.commented`); a reply → the students
  who wrote in that thread before (`class_qa.comment_reply`).
- **Class chat cards** (messaging integration): `classChatCards(ctx, classId)` returns the class's questions
  (teacher: all; students: their own + answered public ones) and comment threads (students: once shared with them)
  as cards; messaging shows them in the class chat between messages, with a ▶ moment chip, Reply / Mark resolved for
  the teacher and the thread reply box. Empty when class_qa is off for the class's teacher (student side for students).

## Data

`class_questions` (+ `classTopicId`, `aiSuggestion`, `answeredAt`; `visibleToClass` is set to false on ask and is the
"public" switch), `class_question_replies`, `transcript_comments` (new, in `messaging.ts`: class, transcript line
`segmentId`, `atSec`, author + role, roster `studentId`, body; `tcm_` ids). Client entry for other features:
`@/features/class_qa/ui` (`AskComposer`, `useTranscriptComments`, `CommentThread`, `ClassChatCardView`).

## Gating

Nav (teacher "Questions", student "Questions"), tabs and the dashboard panel from the manifest (panel re-checks);
pages and tabs re-check; actions `feature: 'class_qa'` (student actions re-check the class's teacher with
`requireStudentFeature`); the summaries student view only offers "Ask" when `class_qa` is on for that teacher; AI
calls and notifications `feature: 'class_qa'`; assistant tools; comment actions `class_qa.comment` / `class_qa.studentComment` /
`class_qa.deleteComment` / `class_qa.deleteStudentComment` (teacher and student actions; student services re-check the class's teacher and the student's
access); the summaries tab and the messaging class chat load threads / cards only when class_qa is on. Usage:
`class_qa.question_asked`, `class_qa.answered`, `class_qa.commented`.

## Assistant tools

`class_qa_unanswered_questions` (read), `class_qa_answer_question` (action).

## Tests

`class-qa.integration.test.ts`: ask → teacher notified → inbox → AI suggestion → answer (public) → student notified →
classmates see it only once answered and public → hide again; validation; not before the class is shared; gating at
teacher and platform level; other workspace's students and teachers get NOT_FOUND. `transcript-comments.integration.test.ts`: teacher thread →
student reply after sharing → notifications, students outside the shared batches, delete rules, line of another
class, validation, class_qa off (teacher / student side / portal / platform), other workspace; class chat cards by
visibility (private question hidden from classmates, public answer shown, threads only after sharing, off → none).

## Prototype parity

| Prototype screen | Route / component | Status |
|---|---|---|
| Student "Ask about 12:34" composer under the player (`core/40-media.js`) | `AskComposer` in the Summary tab | done |
| Marker panel ("Waiting for a reply" / "Answered", reply, timestamp chip) | Summary tab marker card | done |
| Teacher markers + "Reply in Messages" | markers + Reply → `/teach/questions?q=` | done (answers live in Q&A, not Messages) |
| Student class Q&A tab (`student/50-qa.js`): ask privately + ask about a moment | Questions tab | done (class chat belongs to messaging) |
| Teacher questions inbox / dashboard "Waiting for your reply" | `/teach/questions`, dashboard panel | done |
| Per-line transcript comment threads (`core/40-media.js` threadHtml) | Transcript pane threads + timeline dots | done (shared threads) |
| Class chat Q&A / comment cards (`core/50-messages.js` qaCard, threadCard) | `ClassChatCardView` in messaging class chats | done ("Mark as answer" = the teacher's reply) |
