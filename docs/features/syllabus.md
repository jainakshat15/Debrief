# syllabus — Syllabus with AI

Subject → chapter → topic outline per workspace (shared by its teachers; the owner and workspace admins edit),
linked to batches ("Studied by"). Classes link to a chapter and planned topics; coverage per batch is computed from
classes. AI reads a pasted syllabus or an uploaded file into an outline the teacher reviews before saving.

## Route

`/teach/syllabus?subject=` — subject tabs; per subject: "Studied by" batch chips (toggle to link), the outline editor
(numbered chapters and topics, inline rename, drag handles and ↑/↓ to reorder — also across chapters — remove,
"Add topic" (Enter adds the next), "Add chapter"), a sticky "Save outline / Discard" bar, ⋯ Rename / Import / Archive
(with Undo), and "Syllabus covered" (taught / planned / not yet per topic for a batch). Header: "Import with AI",
"New subject". Non-owners see the outline read-only.

Class tab: `syllabus.topics` ("Topics", order 60, teacher + student) — the class's chapter with planned topics marked.

## AI import

`proposeSyllabusImport(ctx, { subjectId | subjectName, source: text | file | subject, text, notes, fileId? })`
→ `ai.generateObject({ feature: 'syllabus', task: 'syllabus.import_outline', caller: ctx })` (teacher's tier, metered)
→ `diffOutline(existing, proposed)` (case/space-insensitive name matching; never removes anything). The dialog shows
new vs already-there chapters and topics; "Add to outline" merges into the editor (new rows badged "New") and the
teacher saves. For a new subject the subject is created and the outline saved.

Files with a text layer are read **in the browser** (`lib/extract-text.ts`, no upload): `.txt/.md`, `.docx` (zip →
`word/document.xml`) and text-based PDFs (Flate streams → text operators), up to 10 MB / 40,000 characters.

**Scans and photos** (a PDF without extractable text, or a PNG/JPEG/WebP photo) are read by multimodal AI: the dialog
asks for an upload slot (`requestImportUploadAction` → presigned PUT, purpose `other`, feature `syllabus`), uploads,
confirms, then calls `proposeImportAction({ source: 'file', fileId })`. The server checks the file is the teacher's own
in the active workspace (`NOT_FOUND` otherwise), `ready`, an allowed type and at most **8 MB**
(`MAX_SYLLABUS_SCAN_BYTES`, checked at the upload slot, on the row and while reading), and sends it as an image part or
a PDF `file` part (`@/lib/ai` `imagePart` / `pdfPart`). The upload is deleted after a successful read. Errors are field
errors on `file` with plain copy ("Scans and photos can be up to 8 MB. Split the file, or paste the text.", "Upload a
PDF or a photo (PNG, JPEG or WebP) of the syllabus.", "The upload didn’t finish. Upload the file again.").

Offline: with `AI_PROVIDER=fake` outside tests, a rule-based reader (`lib/heuristic.ts`) answers the task so demos
produce a real outline. Tests register their own fixtures.

## Saving

`saveOutline(ctx, { subjectId, chapters })` runs in one transaction: rows with ids are renamed / reordered (topics may
move chapters), rows without ids are created, rows that disappeared are **archived** (`archived_at`), never deleted,
so classes and content keep their links. Ids from elsewhere are rejected.

## Public API (`@/features/syllabus`) and pickers

`getSyllabusTree`, `getSyllabusPickerData`, `batchCoverage`, `classTopicOutline`, `proposeSyllabusImport`,
`saveOutline`, `diffOutline`, `mergeOutline`. Client pickers for other features' forms:
`import { SubjectChapterPicker, TopicPicker } from '@/features/syllabus/client'` — load data with
`getSyllabusPickerData(ctx)` on the server and render only when `syllabus` is on.

## Data

`subjects`, `chapters` (+ `archived_at`), `topics` (+ `archived_at`), `batch_subjects` in `src/db/schema/syllabus.ts`.

## Gating

Nav, page (`FeatureOffState`), actions (`feature: 'syllabus'`), services (`requireFeature`), AI calls with the feature
key, class tab via the registry, scheduling's pickers only when on, assistant tools via the manifest.

## Assistant tools

Read: `syllabus_of_batch`, `syllabus_coverage`. Action: `syllabus_add_topics`.

## Tests

`lib/lib.test.ts` (diff, merge, save plan, heuristic reader, .docx and PDF extraction), `server/syllabus.test.ts`
(create/rename/reorder/archive, duplicate names, forged ids, AI import with the fake provider + usage metering,
other teacher denied, blocked when off, coverage from classes), `server/scan-import.test.ts` (photo → image part, scanned
PDF → file part, upload deleted after reading, type and size caps, unfinished upload, another teacher's upload
NOT_FOUND, blocked when off).

## Prototype parity

| Prototype | Route | Status |
|---|---|---|
| Onboarding "Chapters and topics" outline editor (subject tabs, numbered chapters, topics with ↑ ↓ ×, Add topic / Add chapter, Draft with AI / Redraft) | `/teach/syllabus` | Done (as its own page; onboarding belongs to platform UI and can reuse the import dialog) |
| Batches "Studies" subject links | `/teach/syllabus` "Studied by" | Done |
| Dashboard "Syllabus covered" | coverage card | Done here; the dashboard widget belongs to `dashboard` |
| Class hierarchy picker (batch → subject → chapter → planned topics) | pickers | Done |
