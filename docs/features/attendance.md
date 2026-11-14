# Automatic attendance (`attendance`)

Attendance taken from the recording bot's participant data: who joined, when, for how long, and who spoke. The teacher
only corrects exceptions. Depends on `recording`.

## How it is worked out (`server/matching.ts`, `server/compute.ts`)

1. **Roster**: active students of the class's batches.
2. **Matching** participants → students: email (exact, case-insensitive) first; then names — normalised (accents,
   punctuation, "'s iPhone", "(she/her)", device words dropped) and scored with Jaro-Winkler plus a token score
   ("Aarav P", "Patel, Aarav"). ≥ 0.88 matches automatically, 0.62–0.88 is a suggestion the teacher confirms, the host
   is never a student, a student is matched by name at most once. Teacher confirmations are kept on recompute.
3. **Status**: never joined → absent; joined more than 5 min after the start (class start time; the recording start
   for ad-hoc classes) → late; left more than 10 min before the end → "left early" flag; minutes = presence time,
   talk time from the speaker timeline (or transcript).
4. **Overrides**: the AI result is always stored in `aiStatus`; rows the teacher changed (`source = 'teacher'`, "Set by
   you") keep their status on recompute; **Undo my changes** restores `aiStatus` (notes are kept).

Uploads have no join/leave times, so attendance for them is marked by the teacher (rows show "Not taken yet").

## Data

`attendance` (+ `aiStatus`, `leftEarly`, `participantId`), `participants` match columns.

## UI

- Class tab **Attendance** (teacher): KPI tiles (Attendance % with "x of y attended", Present, Late, Absent, Excused),
  "Who was in class" with the source line, **Undo my changes** (confirm), **Mark all present**, more menu (Download
  CSV, Notify absent students), filter chips (All · Late · Absent · Excused · Didn't speak), table (student + batch,
  joined + "+N min", time in class bar, talk time / Silent, 4-way status with "Set by AI / Set by you", note saved on
  blur, overall rate across the teacher's classes), "People we couldn't match" with a student picker and Confirm.
  Wide table scrolls sideways with a sticky first column on phones.
- Class tab **My attendance** (student): status, joined at, time in class, talk time.
- `/learn/attendance` (student): rate tiles and own history across teachers (only where attendance is on).

## Jobs and actions

`attendance.compute` (queued by the recording import). Actions: set status, set note, mark all present, undo my
changes, confirm participant, recompute, export CSV, notify absent students.

## Gating

Tabs + nav (`/learn/attendance`) from the manifest; tab/page re-check (`FeatureOffState`); actions
`feature: 'attendance'`; the job re-checks the teacher (and `computeAttendance` returns `feature_off`); the recording
import only queues it when on; student data requires the student side for that teacher; notifications
`feature: 'attendance'`; assistant tools. Usage: `attendance.present` (quantity = minutes in class, once per student
and class), `attendance.overridden`, `attendance.exported`.

## Assistant tools

`attendance_for_class`, `attendance_for_student` (read), `attendance_mark` (action).

## Tests

`server/matching.test.ts` (normalisation, similarity, email/name/suggested matches, host, teacher-confirmed, status
rules, rate); `attendance.integration.test.ts` (computed rows, override/note/undo/mark-all/CSV, recompute keeps
overrides, confirm unmatched participant, notify absent, feature off at teacher and platform level, other tenant).

## Prototype parity

| Prototype screen (`teacher/34-attendance.js`, `core/61-classes-data.js`) | Route / component | Status |
|---|---|---|
| KPIs with attendance rate and InfoTip | Attendance tab `StatGrid` | done (rate meter shown as text) |
| "Who was in class" + source line + "N changed by you" | done | done |
| Undo my changes / Mark all present | done | done |
| Filter chips All · Late · Absent · Excused · Didn't speak | done | done |
| Row: joined + "+N min", minutes bar, talk time / Silent, 4-way status + Set by AI/you, note | done | done |
| CSV export, notify absent, unmatched participants, overall rate | (not in prototype) | added |
| Student own attendance | "My attendance" tab + `/learn/attendance` | done |
