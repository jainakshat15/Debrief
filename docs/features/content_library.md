# Content library (`content_library`)

One place for everything a teacher makes or uploads: study notes, flashcards, practice sets, cheat sheets, case
studies, uploaded files, links — and quizzes when `quizzes` is on. Organised by the syllabus, shared with batches or
individual students, tracked per student.

## Teacher

- **Library** (`/teach/library`): syllabus tree (subject › chapter › topic, "Not linked to the syllabus"), search,
  filters (type, batch, class, status draft / shared / not shared, difficulty when on, source), sort, grid / list,
  bulk share / move to topic / delete, and a detail panel (where it's used, shared with, preview).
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
- **Class Content tab** (`classTabs`): items made for / shared with that class, with the Create menu pre-filled.

## Student

- `/learn/content`: everything shared with them (open, not revoked, ready, from a teacher who teaches them with the
  feature's student side on); `/learn/content/[itemId]`: viewer per type — flashcard study (flip, I knew it / Didn't
  know, study the missed ones), practice with hints and answers behind "Show", notes / cheat sheets / case studies,
  links, files (download through `/api/files/[id]`, granted by `file-access.ts`). Opening is tracked; "Mark as
  complete" records done.
- Student home widget "New for you"; class Content tab for students.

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

`content-library.integration.test.ts`: create / edit / validation, audience resolution (batch + named students,
deduped), re-share updates, opened / done tracking, unshare, open dates, drafts and deleted items hidden, only own
batches, feature off (teacher + student, restored when back on), platform off, cross-tenant denial.

## Prototype parity

See the checklist at the end of this file (filled in after side-by-side screenshots).
