# Plan 12 — Build the missing prototype screens

Source: `docs/parity.md` (rows marked Close with "not built" / Missing). Product owner: "build the missing prototype
screens from parity.md too". Each item: match the prototype screen (`../prototype`, shots named in parity.md),
gate it by the owning feature(s) end to end (docs/features/README.md checklist), test it (integration + a Playwright
check), and flip its parity.md row.

## Group A — dashboard, insights, student side (agent PA)
Owns: `src/features/{dashboard,student_insights,student_portal}/**`, the student Overview tab and student class cards
in `src/features/scheduling/components/student-*` (only those files), `/teach/page.tsx`, `/learn/page.tsx`.
1. Dashboard **Class by class** charts (prototype `t-dashboard`): per recent class — attendance %, average quiz/
   assignment score, questions asked — for the selected batch; uses attendance/quizzes/assignments/class_qa data,
   each series gated by its feature; chart primitives from the design system with table fallback.
2. Dashboard **Usage · last 30 days** card for the teacher: recording minutes, AI spend vs their monthly AI budget
   (from `_admin` budget settings), active students, content made — from `usage_events` / `ai_usage`.
3. Student profile **action items card**: the student's to-dos from class action items (summaries) with done state.
4. Student home class cards **"n/m done"** bar and class Overview **header progress meter**: items shared for that
   class (summary read, content opened, quiz taken, assignment submitted, to-dos ticked) — define "done" per type,
   gated per feature.
5. Student **action items in "Due next"** (summaries to-dos with due dates).

## Group B — assignments, planner, class actions (agent PB)
Owns: `src/features/{assignments,planner,ai_content}/**`, `src/features/scheduling/components/class-*` (teacher side)
and `src/features/scheduling/server/**`.
1. **Draft with AI** in the assignment form: new `ai_content` API `draftAssignment(ctx, { classId?, topicIds, difficulty,
   kind })` → title, instructions, marks, rubric suggestion; teacher reviews; gated by `ai_content` (button hidden when off).
2. **Per-row Remind** on the assignment tracking page and **per-column "Remind N"** in the class Submissions grid;
   dedupe per student per day.
3. Submissions grid: per-student **completion of summary / flashcards / content** (columns per shared item; gated by
   content_library / summaries).
4. Planner **per-row PDF / material attachment**: attach a library item or upload a file to a planned session; when
   scheduled, it is shared as pre-class content for that class (content_library gated; upload via lib/storage).
5. **Start class now** on a scheduled class: starts it now (moves start time, sends the bot now if recording is on,
   notifies students) — real behaviour, not a demo.
6. Planner **video platform picker** (Zoom / Meet / Teams / other) with a per-platform link field and validation.

## Group C — recording, summary, messages (agent PC)
Owns: `src/features/{recording,summaries,class_qa,messaging}/**`, `src/db/schema/{recordings,summaries,messaging}.ts`.
1. **"Who talked when" speaker lanes** under the player (prototype `t-summary*`): one lane per speaker from transcript
   segments / speaker timeline, click to seek, teacher vs students coloured; phone layout.
2. **Per-line transcript comment threads**: teacher and students comment on a transcript line (students only on
   published summaries of their batches; private vs shared), notifications, gated by `class_qa`.
3. **Q&A cards inside class chats**: class chats show class_qa questions as cards with jump-to-moment and reply,
   when both `messaging` and `class_qa` are on.
4. Quick review **step 1 "Who and what was this class?"** (batches, subject/chapter/topics) inside the review flow,
   using scheduling's update API and syllabus pickers (`@/features/syllabus/client`).
5. Student summary **due-date strip** above the player (shared items for this class with due dates).
6. Student class **Content as a split pane** inside the class page (list + viewer), standalone pages kept.

## Rules
Same as `docs/plans/phase-2-rules.md`: own only your folders (shared tables read with Drizzle; other features through
their `index.ts` / `client.ts`); schema changes only in your schema files + `npm run db:generate` (integrator
regenerates); every change gated, tested, works at 360px and in dark mode; update `docs/parity.md` rows you close and
the feature docs. `npm run check` and `npm run build` must pass.
