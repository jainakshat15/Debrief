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

## Data

`class_questions` (+ `classTopicId`, `aiSuggestion`, `answeredAt`; `visibleToClass` is set to false on ask and is the
"public" switch), `class_question_replies`.

## Gating

Nav (teacher "Questions", student "Questions"), tabs and the dashboard panel from the manifest (panel re-checks);
pages and tabs re-check; actions `feature: 'class_qa'` (student actions re-check the class's teacher with
`requireStudentFeature`); the summaries student view only offers "Ask" when `class_qa` is on for that teacher; AI
calls and notifications `feature: 'class_qa'`; assistant tools. Usage: `class_qa.question_asked`,
`class_qa.answered`.

## Assistant tools

`class_qa_unanswered_questions` (read), `class_qa_answer_question` (action).

## Tests

`class-qa.integration.test.ts`: ask → teacher notified → inbox → AI suggestion → answer (public) → student notified →
classmates see it only once answered and public → hide again; validation; not before the class is shared; gating at
teacher and platform level; other workspace's students and teachers get NOT_FOUND.

## Prototype parity

| Prototype screen | Route / component | Status |
|---|---|---|
| Student "Ask about 12:34" composer under the player (`core/40-media.js`) | `AskComposer` in the Summary tab | done |
| Marker panel ("Waiting for a reply" / "Answered", reply, timestamp chip) | Summary tab marker card | done |
| Teacher markers + "Reply in Messages" | markers + Reply → `/teach/questions?q=` | done (answers live in Q&A, not Messages) |
| Student class Q&A tab (`student/50-qa.js`): ask privately + ask about a moment | Questions tab | done (class chat belongs to messaging) |
| Teacher questions inbox / dashboard "Waiting for your reply" | `/teach/questions`, dashboard panel | done |
