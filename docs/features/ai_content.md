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
  polls the status.
- **Refine** saved items: make it easier / harder / shorter, add examples, write it again, or a custom instruction.
  History is kept on the item.
- **Quiz builder helpers**: "Add questions with AI" (not saved until the teacher saves) and "Regenerate" one question.

## Validation and repair

All calls go through `@/lib/ai` `generateObject` with zod schemas (`schemas.ts`), feature `ai_content`, the teacher's
tier, `kind: 'generate'`. The gateway retries once with the validation problems ("repair"); `lib/sanitize.ts` then
fixes what a schema can't: out-of-range or missing correct answers (dropped), duplicate/empty options (deduped and
re-indexed), one-answer questions with several answers (become several-answers), True/False in reverse order,
negative tolerance, topic names → syllabus ids, levels per the request. If nothing usable is left the run fails with a
clear message.

## Data

No new tables: `content_items.source = 'ai'`, `generation` JSON (`state`, `progress`, `message`, `error`, `request`,
`repaired`, `model`, `tier`, `history`).

## Gating

Every action `feature: 'ai_content'`; quiz generation also requires `quizzes`; the job re-checks the feature (skipped
when off); UI entry points (Create with AI, refine menu, builder AI panel, regenerate) render only when on; assistant
tools `ai_content_make_quiz`, `ai_content_generate_for_class` are offered only when on.

## Tests

`ai-content.integration.test.ts`: sanitize repairs, difficulty assignment (incl. off), topic distribution; quiz
generation through the job with an invalid first answer repaired; unusable output → failed state; notes + refine;
gating (ai_content off, quizzes off for quiz type, platform off); cross-tenant refine denied. Fake provider fixtures
only, no network.

## Prototype parity

See the shared checklist in [content_library.md](content_library.md#prototype-parity-content-quizzes-ai-content-difficulty).
