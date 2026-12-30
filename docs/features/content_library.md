# Content library (`content_library`)

One place for everything a teacher makes or uploads: study notes, flashcards, practice sets, cheat sheets, case
studies, uploaded files, links — and quizzes when `quizzes` is on. Organised by the syllabus, shared with batches or
individual students, tracked per student.

## Teacher

- **Library** (`/teach/library`): syllabus tree (subject › chapter › topic, "Not linked to the syllabus"), search,
  filters (type, batch, class, status draft / shared / not shared, difficulty when on, source), sort (newest, oldest,
  title, most shared, **Highest average score** when `quizzes` is on — quizzes by the average of each student's best
  finished attempt, everything else last), grid / list,
  bulk share / move to topic / delete, and a detail panel (where it's used, shared with, preview). Filters, sort and view live
  in the URL (`?in=ch:…&type=quiz&level=hard&sort=score&view=list`; parsed with zod in `lib/library-query.ts`, invalid
  values fall back to defaults; changes use `history.replaceState`, so reloads and shared links keep the view without
  a server round trip).
- **Create** menu (library, class Content tab): Quiz, Assignment (when `assignments` is on), Study notes, Flashcards,
  Practice set, Upload a file, Cheat sheet, Case study, Link. Text types open the AI configure dialog when
  `ai_content` is on ("Create with AI" or "Start from scratch").
- **Editor** (`/teach/library/new`, `/teach/library/[itemId]/edit`): Markdown sections with preview (rendered safely —
  no raw HTML), flashcards, practice problems with hints and worked answers, link, file upload (presigned upload,
  `purpose = content`), difficulty (when on), class / subject / chapter / topics, save or save as draft.
- **Item** (`/teach/library/[itemId]`, `?share=1` opens sharing): preview, AI refine (when on), shares with each
  student's status (not opened / opened / done), unshare, duplicate, delete.
- **Share**: batches and/or students from the teacher's batches, optional open and close dates, a message. Sharing a
  draft publishes it; sharing again with the same target updates the dates. Students get a notification
  (`content_library.shared` / `quizzes.shared`).
- **Share on WhatsApp** (item page, once shared and with the student portal on): `WhatsAppButton` with the title, dates
  that are the same for everyone, and the student link. Students still sign in to open it.
- **Class Content tab** (`classTabs`): items made for / shared with that class, with the Create menu pre-filled.

## Student

- `/learn/content`: everything shared with them (open, not revoked, ready, from a teacher who teaches them with the
  feature's student side on); `/learn/content/[itemId]`: viewer per type — flashcard study (flip, I knew it / Didn't
  know, study the missed ones), practice with hints and answers behind "Show", notes / cheat sheets / case studies,
  links, files (download through `/api/files/[id]`, granted by `file-access.ts`). Opening is tracked; "Mark as
  complete" records done.
- Student home widget "New for you" (`content_library.new-for-you`, order 20): study material not finished yet
  (quizzes excluded — they are in "Due next"), only from teachers with `content_library` **and** the student portal on;
  hidden when none. Class Content tab for students: a split pane as in the prototype (list with type, level, due date
  and done state on the left; the selected item on the right with the teacher's message, the body, "Mark as complete"
  and "Open full page"); opening an item records "opened".

## Data

`content_items` (types now include `cheatsheet`, `case_study`, `link`; `body` JSON per type; `generation` JSON),
`content_shares` (+ `opensAt`), `content_progress` (opened / done per student), `content_folders` (unused in the UI:
folders are the syllabus tree, as in the prototype). Deleting archives the item and revokes its shares (progress and
marks are kept).

## Public API (`@/features/content_library`, server)

`getOwnedItem`, `listLibrary`, `loadSyllabusTree`, `teacherClasses`, `resolveAudience`, `teacherBatches`,
`loadStudentItems`, `getStudentItem`, `CONTENT_TYPE_META`, `visibleTypes`. Page helpers: `page-guards.tsx`.

## Gating

Nav (teacher Library, student Content), every page (`teacherPage` / `studentPage`), every action (`feature:
'content_library'`), student visibility per owning teacher (`studentFeaturesFor`), file access, notifications, class
tabs and home widget via the registry, assistant tools (`content_find`, `content_share_with_batch`).

## Tests

`lib/library-query.test.ts` (URL params parse / write / round trip, sorts incl. Highest average score, average of best
scores). `content-library.integration.test.ts`: create / edit / validation, audience resolution (batch + named students,
deduped), re-share updates, opened / done tracking, unshare, open dates, drafts and deleted items hidden, only own
batches, feature off (teacher + student, restored when back on), platform off, cross-tenant denial.

## Prototype parity (content, quizzes, AI content, difficulty)

Checked side by side at 1440 px and 390 px (puppeteer screenshots of `../prototype/admin.html#…` /
`participant.html#…` against the production build on PGlite).

| Prototype screen                                                                                    | Route / component                                                                                                        | Status                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin.html#library` — Content library (tree, toolbar, cards)                                       | `/teach/library` (`library-browser.tsx`)                                                                                 | Done: same header copy, Browse tree with counts, Type / Batch / Class / Status / Difficulty / Source / Sort, grid/list, cards with type + level + status chips, syllabus crumb, topic tags, class, students · batch, % done bar, source · age             |
| `admin.html#library-list` — list view                                                               | `/teach/library` (list toggle)                                                                                           | Done                                                                                                                                                                                                                                                      |
| `admin.html#library-quiz` — detail drawer                                                           | Sheet in the library + `/teach/library/[itemId]`                                                                         | Done; the drawer shows where it's used and progress, the full preview and per-student status are on the item page                                                                                                                                         |
| Library bulk bar (share, move to topic, delete)                                                     | `library-browser.tsx`, `share-dialog.tsx`, `move-dialog.tsx`                                                             | Done                                                                                                                                                                                                                                                      |
| Create menu (Quiz, Assignment, Study notes, Flashcards, Practice set, Upload)                       | `create-menu.tsx`                                                                                                        | Done, plus Cheat sheet, Case study, Link (plan 07); Assignment only when `assignments` is on                                                                                                                                                              |
| Configure dialog ("How much of each topic", count, difficulty, Create with AI / Start from scratch) | `ai_content/components/generate-dialog.tsx`                                                                              | Done, plus source (class / topics / pasted text), question types, tone                                                                                                                                                                                    |
| `admin.html#qz-new`, `#qz-build` — quiz builder                                                     | `/teach/quizzes/new`, `/teach/quizzes/[itemId]/edit`                                                                     | Done: Details, Timer and attempts, question cards (type, marks, seconds, level, topic, reorder, duplicate, delete), Add a question bar, AI panel, Summary with mix + Balance difficulty, Preview as a student, Save / Save as draft, sticky bar on phones |
| `admin.html#class-content` — class Content tab                                                      | `classTabs` → `class-content-tab.tsx` (rendered by the class page of agent C)                                            | Done (needs C's class layout to show)                                                                                                                                                                                                                     |
| `participant.html#content` — student content + quiz                                                 | `/learn/content`, `/learn/content/[itemId]`, `/learn/quizzes/[itemId]` (+ `/take`, `/results`) and the student class tab | Done; split pane in the class tab (`class-content-split.tsx`) and the standalone routes                                                                                                                                                |
| Quiz runner (clock, dots, locked per-question, confirm unanswered)                                  | `quiz-runner.tsx`                                                                                                        | Done, server-timed                                                                                                                                                                                                                                        |
| Quiz result (Your score, Try again, Your score by difficulty, Review)                               | `quiz-result-view.tsx`                                                                                                   | Done                                                                                                                                                                                                                                                      |
| Flashcards "Tap a card to flip it"                                                                  | `flashcard-study.tsx`                                                                                                    | Done as a study mode (flip, I knew it / Didn't know, study the missed ones) plus "See all cards"                                                                                                                                                          |

Closed gaps: "Highest average score" sort (average of students' best finished quiz score; other items last), library
filters / sort / view kept in the URL, a section input on each builder question, topic names on the quiz intro.
