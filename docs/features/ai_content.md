# AI-made content (`ai_content`)

Depends on `content_library`. Drafts quizzes, study notes, flashcards, practice sets, cheat sheets and case studies
from a class (summary + topic notes + transcript), syllabus topics, or pasted text. Results land as **drafts** for the
teacher to review; nothing reaches students until they share it.

## Flows

- **Create with AI** (Create menu → configure dialog): where (class, or subject › chapter), topics with weight sliders
  ("How much of each topic"), count, question types (quiz), difficulty incl. Mixed (when `difficulty` is on), tone
  (friendly / neutral / exam-style), extra instructions. "Start from scratch" opens the empty editor instead.
- **Runs as a job** (`ai_content.generate`): the draft item is created straight away with `generation.state = queued`;
  the job moves it through `running` (progress + message) to `done` or `failed` (error + "Try again"). The item page
  polls the status. If `ai_content` (or `quizzes`, for a quiz) is turned off for the owner before the job starts, the
  draft becomes `skipped` with a message ("AI-made content was turned off before the AI started on this draft…"):
  the library shows a "Not written" badge, the item page stops polling and shows the message with "Try again" (once
  the feature is back on), and the teacher can also edit the empty draft by hand.
- **Refine** saved items: make it easier / harder / shorter, add examples, write it again, or a custom instruction.
  History is kept on the item.
- **Quiz builder helpers**: "Add questions with AI" (not saved until the teacher saves) and "Regenerate" one question.

## Draft an assignment

`draftAssignment(ctx, { classId?, topicIds, difficulty?, kind, marks? })` (`server/draft-assignment.ts`, action
`draftAssignmentAction`, client entry `@/features/ai_content/client` → `DraftAssignmentButton`) writes a draft
assignment — title, instructions (Tasks / Submit / Marking), marks and a rubric suggestion whose points add up to the
marks (`fitRubric`) — from a class the teacher taught (`classMaterial`) or syllabus topics (`topicMaterial`).
`kind`: practice problems, written answer or small project. Keeps the marks the teacher set; difficulty only with
`difficulty` on. Nothing is saved: the assignment form fills the draft in for review. Task `ai_content.draft_assignment`,
feature `ai_content` (metered, budget-guarded by `@/lib/ai`); in dev/e2e with the fake provider an offline fixture
writes a plausible draft. Gated by `ai_content` (action and button). Tests: `draft-assignment.integration.test.ts`.

## Validation and repair

All calls go through `@/lib/ai` `generateObject` with zod schemas (`schemas.ts`), feature `ai_content`, the teacher's
tier, `kind: 'generate'`. The gateway retries once with the validation problems ("repair"); `lib/sanitize.ts` then
fixes what a schema can't: out-of-range or missing correct answers (dropped), duplicate/empty options (deduped and
re-indexed), one-answer questions with several answers (become several-answers), True/False in reverse order,
negative tolerance, topic names → syllabus ids, levels per the request. If nothing usable is left the run fails with a
clear message.

## Data

No new tables: `content_items.source = 'ai'`, `generation` JSON (`state`: queued / running / done / failed /
skipped, `progress`, `message`, `error`, `request`,
`repaired`, `model`, `tier`, `history`).

## Gating

Every action `feature: 'ai_content'`; quiz generation also requires `quizzes`; the `ai_content.generate` job
deliberately declares no `feature` (the runner would complete it as skipped without calling the handler, leaving the
draft "queued"): `runGeneration` re-checks `ai_content` (and `quizzes` for a quiz) for the owner itself and marks the
draft `skipped` without calling the AI; UI entry points (Create with AI, refine menu, builder AI panel, regenerate) render only when on; assistant
tools `ai_content_make_quiz`, `ai_content_generate_for_class` are offered only when on.

## Tests

`ai-content.integration.test.ts`: sanitize repairs, difficulty assignment (incl. off), topic distribution; quiz
generation through the job with an invalid first answer repaired; unusable output → failed state; notes + refine; a queued draft becomes `skipped` (no AI call) when `ai_content` is
turned off by the teacher or the platform, or `quizzes` for a quiz, and "Try again" writes it once it's back on;
gating (ai_content off, quizzes off for quiz type, platform off); cross-tenant refine denied. Fake provider fixtures
only, no network.

## Prototype parity

See the shared checklist in [content_library.md](content_library.md#prototype-parity-content-quizzes-ai-content-difficulty).
