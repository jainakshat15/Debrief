# Plan 07 — Content library, AI content, quizzes, difficulty (agent K)

Features: `content_library`, `ai_content`, `quizzes`, `difficulty`. Prototype references: `teacher/40-content.js`,
`teacher/42-quiz-builder.js`, `teacher/70-library.js`, `core/30-content.js` (content types, generation, refine),
`core/36-difficulty.js`, `core/65-content-data.js`, `student/40-work.js`, `css/difficulty.css`.

## content_library
- Library of items: notes/article, flashcard deck, practice set (exercises), cheat sheet, case study, file
  (upload any doc), link, and quizzes (when `quizzes` on). Grid and list views, filters (type, batch, subject/topic
  when `syllabus`, difficulty when `difficulty`, status draft/shared), search, folders by topic.
- Rich editor for text content (Markdown-based with preview; safe rendering), flashcards editor, practice set editor.
- Share to batches or specific students with optional open/close dates; track who opened; unshare.
- Class **Content** tab: items linked to a class.
- Student: "My work" shows shared content; viewers for each type (flashcard study mode with flip + know/don't know,
  practice with reveal answers).

## ai_content
- Generate from a class (transcript + summary), a topic, or pasted text: quiz, notes, flashcards, practice set, cheat
  sheet; options: number of items, question types, difficulty (easy/medium/hard/mixed — only if `difficulty`), tone;
  `generate` task kind with teacher's tier; structured output validated; results land as drafts to review.
- Refine: "make easier/harder", "shorter", "add examples", regenerate one question.
- Runs as job for large outputs with progress state.

## quizzes
- Builder: question types (single choice, multiple choice, true/false, short answer with accepted answers, numeric
  with tolerance, long answer graded manually), marks, explanation, topic, reorder/duplicate/delete, sections.
- Timers: whole-quiz time limit and/or per-question time; attempts allowed; shuffle questions/options; show results
  (immediately / after close / never); pass mark.
- Student taking flow: start → timer (server-authoritative deadline, survives refresh, auto-submit at time-out),
  question navigator (number buttons), save answers as they go, submit, results with explanations per settings.
- Auto-grading; manual grading queue for long answers (feeds "Work to grade"); results per quiz: score distribution,
  per-question correctness, per-topic.

## difficulty
- Difficulty on questions, quizzes (computed mix "4 easy · 4 medium · 2 hard"), content items, assignments (field owned
  by assignments, picker component exported from here). **Balance difficulty** suggests changes to reach a target mix.
- Student result: score by difficulty; teacher student-profile widget "Score by difficulty" (exported component used by
  `student_insights`).
- When `difficulty` is off: no badges, pickers or filters anywhere; stored values kept.

## Assistant tools
Read: find content, quiz results, weak questions. Actions: make a quiz (topic, count, difficulty, batch), generate notes
/flashcards for a class, share an item with a batch, close a quiz.

## Tests
Grading for every question type, timer edge cases (refresh, expiry, late submit rejected), shuffle determinism per
attempt, share audience resolution, AI generation validation and repair (fake AI), difficulty mix computation and
balance, gating for each feature (e.g. `quizzes` off but `content_library` on → quiz type hidden everywhere).
