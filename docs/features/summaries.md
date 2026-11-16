# AI class summaries (`summaries`)

After a class is processed the teacher answers a quick review; Debrief then writes the summary (TL;DR, per-topic
summaries with key points, examples and timestamps, key moments, follow-ups, key terms, action items). The teacher
edits, regenerates sections, keeps versions and shares it with students. Depends on `recording`.

## Flow

1. `summaries.detect-topics` (queued by the recording import): the AI splits the recording into topics
   (`long_context` model of the teacher's tier) and maps them to syllabus topics (chapter topics or planned topics,
   word overlap). Never overwrites a reviewed class.
2. **Quick review** (Summary tab while the class `needs_review`): how to find topics — **Let AI decide** (shows the AI
   list), **Check AI's list** (rename, times m:ss, link to syllabus, Merge ↓, remove, add), **My own list** (tick
   syllabus topics, type new ones, optional times — untimed topics are spread evenly); what to emphasise (+ chips);
   sections to include; content to create now (quiz / flashcards / study notes / practice set + difficulty, only with
   `ai_content`; `difficulty` adds the picker); "What we captured" aside (length, speakers, questions, who spoke,
   attendance (AI), what was planned). **Write summary and content** → `submitReview` → `summaries.generate`.
3. `summaries.generate`: transcripts over 120 000 characters are chunked (48 000-char chunks, 3 overlapping lines) and
   summarised per chunk first (`summaries.chunk_notes`, map → reduce); structured output validated with zod. In
   "check"/"manual" mode the teacher's topics are kept exactly. Writes topics, key moments, concepts, action items (if
   the section is on), TL;DR and follow-ups; previous content becomes a version; class → `ready`; teacher notified;
   content types are handed to `ai_content` by enqueueing **`ai_content.generate-from-class`**
   `{ classId, types, difficulty }` (contract for agent K).
4. Summary tab: share bar (not shared / shared with batches · version), **Share with DSA Batch 7 / Share with students**
   (pick batches; students notified), Stop sharing, more menu (Version history sheet with preview + restore, Review
   again, Rewrite everything); player with the topic timeline and question markers + Topics / Transcript pane; TL;DR
   edit + regenerate; topic accordions (number in timeline colour, gist, time range plays, understanding signal +
   teacher note — teacher only, question count, key points, examples, key terms, syllabus link, edit, regenerate);
   key moments (jump), "Before the next class" (edit), action items.
5. Student Summary tab: only when published to one of their batches, the class is `ready` and the summary section is
   on — same layout without teacher-only fields; "Ask about 12:34" / "Ask about this part" when `class_qa` is on.

In development with `AI_PROVIDER=fake`, the fake's answer for these tasks is a transcript-grounded draft
(`server/heuristics.ts`) so the demo reads like a real class; tests register their own fixtures.

## Data

`class_summaries` (+ `publishedAt`, `audienceBatchIds`, `generatingSection`), `class_summary_versions` (new; id
prefix `smv_` — the platform id registry has no prefix for it yet), `class_topics`, `class_moments`,
`class_concepts`, `class_action_items`; review answers on `classes` (`reviewMode`, `reviewSetup`, `sections`,
`autoContentTypes`, `difficulty`).

## Gating

Tabs + dashboard counter "Classes to review" from the manifest (counter re-checks the feature); tab re-check;
actions `feature: 'summaries'`; jobs `feature: 'summaries'` (skipped when off; the recording import only queues
detection when on); students need the student side for the class's teacher (`loadStudentClass(..., 'summaries')`);
AI calls `feature: 'summaries'`; notifications `feature: 'summaries'`; assistant tools. Usage:
`summaries.review_submitted`, `summaries.regenerated`, `summaries.published`.

## Assistant tools

`summaries_classes_to_review`, `summaries_get_summary` (read), `summaries_regenerate`, `summaries_publish` (action).

## Tests

`server/chunking.test.ts` (chunk sizes, overlap, long lines, syllabus matching, drafts);
`summaries.integration.test.ts` (review → generate with the long-context fake, prompt includes the teacher's
emphasis, topics kept in check mode, edit → version, regenerate TL;DR, restore, publish → student sees it without
teacher-only fields, audience batches, validation, gating at teacher/platform/institute level, other tenant,
student loses access when the teacher turns it off while data is kept).

## Prototype parity

| Prototype screen | Route / component | Status |
|---|---|---|
| Post-class form (`teacher/32-postclass.js`) steps 2–5 + "What we captured" | Summary tab quick review | done |
| Step 1 "Who and what was this class?" (batch/subject/chapter picker) | — | gap: class metadata is edited on the classes feature's page |
| Generating progress | "Writing your class" card | done (steps shown, not animated per job) |
| Summary tab (`core/40-media.js` summaryTabHtml): player + Topics/Transcript, TL;DR, accordions, expand/collapse, signal pills, questions per topic, key terms, syllabus chip | Summary tab | done |
| Class sections dialog | Quick review step 3 / Review again | partial |
| Student summary (`student/30-summary.js`) with "Before the next class" | Student Summary tab | done ("Mark as watched" belongs to assignments) |
| Edit / regenerate / versions / publish | (not in prototype) | added |
| Action items tab (`#class-actions`): your follow-ups ("Only you see these") and student to-dos per student or everyone, add / tick / remove, due date, sharing state | class tab **Action items** (teacher) | done |
