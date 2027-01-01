# Class recording (`recording`)

Three ways to get a recording into a class: the **class recorder** (our Chrome extension, free), an **upload**, and the
**Recall.ai bot**, which exists only when the server has a Recall key. Depends on `scheduling`.

## Recordings

`/teach/recordings`: every recorded class with its transcript. Setting up the recorder is one step away at
`/teach/recorder` ("Recorder settings"; the extension opens this address). The extension and the app are offered at the
bottom of the sidebar (`GetTools`). Inside the app, waiting updates are shown above them (`AppUpdateCard`).

## Class recorder

| Step | How |
|---|---|
| Set up | `/teach/recorder`: add the extension (store link, or `/api/extension/download`, a zip made for this website), connect Drive (`/api/drive/connect` → Google → `/api/drive/callback`), choose the folder ("Debrief Classes" is made by default; create a new one or pick another). The page and the extension greet each other with `postMessage` (`extension/site.js`). |
| Sign-in | The extension has none of its own: it calls `/api/extension/session` with the website's cookie. |
| Record | Popup → Start. `offscreen.js` records the tab (720p, 15 fps) plus the microphone, written to disk as it goes. `meeting.js` reads names, speaking marks and the mute button from the meeting page; `tracker.js` turns that and the sound levels into turns in ms from the start of the video. It stops when the call ends, the tab closes or the teacher presses Stop. |
| Save | `/api/extension/uploads` opens a resumable Drive upload; the browser sends the video straight to Google and carries on after a lost connection or a restart; `/api/extension/recordings` then stores the recording, people and turns (safe to repeat: `clientId`), and writes "… - who spoke.txt" next to the video. |
| Tell students | Once shared, **Share on WhatsApp** types a message with the student's class link. It never links to Drive: students need no access to the file. |
| Watch | `/api/recordings/<id>/media` streams from Drive in parts of at most 4 MB, after checking access. Students see it once the teacher presses "Share with students" (`recordingShared`) or shares the class. |

Code: `server/drive.ts` (connection, folders; tokens encrypted with `@/lib/crypto`), `server/extension.ts`,
`server/media.ts`, `server/recorder-package.ts`, `@/lib/drive` (Google API). Table `drive_connections` (one per
teacher). If Google ends the connection, the status becomes `revoked` and the UI asks to connect again.

The transcript comes from the **desktop app** ([desktop.md](../desktop.md)): `getTranscriber()` returns null, so recordings
finish with `transcriptStatus: 'pending'`, the app picks them up from `/api/desktop/recordings`, and
`saveDesktopTranscript` (`server/desktop.ts`) stores the words, given to speakers by `speakers.ts`. The teacher sees it
first; students after the recording is shared. `/teach/recordings` lists every recording with its transcript and, inside the app, the app's work on them. The speech
model is in Settings → Transcripts, updates are in Settings → Desktop app (`/teach/app` leads there), or the
download when opened in a browser. `recorder_installs` remembers when a teacher's extension was last seen, so the app can
show that it is connected.
Speaking marks: Google Meet is covered by `npm run test:recorder` with a stand-in page; Zoom, Teams and Webex rely on
page details that need checking in real calls. The teacher's microphone is recorded only while the meeting shows it as
unmuted; if the mute button can't be found it stays off until the teacher presses "Record my voice anyway".

**Draft transcript (Google Meet).** `meeting.js` switches Meet's captions on in the class language, hides them (the popup or
Meet's own button shows them) and reads them; `draft.js` makes a text file from them. It also records the teacher and the
students as separate sound files. All of that stays in the extension's storage: only the teacher who recorded the class
can save it from the popup, nothing is sent to Debrief, and `tidy` in `background.js` deletes it after two weeks. If no
captions were saved, the draft file describes how the page looked (no spoken words), to send to support.
Captions rely on Meet's page details too, so check them in a real call after Meet changes. When nobody can be recognised the turn says "Unknown speaker".

## The bot (only with `RECALL_API_KEY`)

`recallEnabled()` gates every action, job, page text, assistant tool and the webhook. Bots left from before a key was
removed are marked deleted.

## What it does

| Flow | How |
|---|---|
| Scheduled class | `recording.schedule-bot` creates a bot with `join_at` = start − 2 min (Recall "scheduled bot" when > 10 min ahead, so it is guaranteed to join on time). Bot name: workspace setting `botName`, else "BrightPath Academy Notetaker" / "Priya's Notetaker (Debrief)". Recording config per Recall docs: `recallai_streaming` transcript (`prioritize_accuracy`), `video_mixed_mp4`, `participant_events`, `meeting_metadata`, automatic leave (waiting room 10 min, nobody joined 15 min). |
| Reschedule / link change | Same job: `PATCH` the bot while `join_at` is more than 10 min away, otherwise delete + create (Recall rules). |
| Cancel / not recorded / feature off | Same job: delete the scheduled bot (or "leave call" when it is less than 10 min away or dispatched). |
| Send the bot now / Try again | `sendBotNowAction` — ad-hoc bot, class → `bot_joining`. |
| Record by link (ad hoc) | `recordAdHocAction` / `recordAdHoc()` — creates a class (`recordingSource = 'link'`) and sends the bot. Exposed for the classes feature's "New class" UI and the assistant. |
| Upload a recording | Presigned PUT via `/api/files/upload-url` (purpose `recording`, feature `recording`), `PATCH /api/files/<id>`, then `attachUploadAction` → `recording.transcribe-upload`. |
| Status webhooks | `/api/webhooks/recall` (platform) verifies + stores + enqueues `recording.webhook` → `processWebhookEvent`. |
| Polling backstop | `recording.sync-bot` polls `GET /bot/{id}` (every 4 s with the fake provider, 5 min with Recall) until the bot is finished; `recording.reconcile` (every 15 min, self-re-queuing) schedules bots the scheduler missed and re-syncs stuck bots. |
| Import | On `bot.done` (or `transcript.done` / `recording.done`), `recording.import` downloads transcript + participants + participant events + speaker timeline, stores segments, participants (presence and talk time) and the speaker timeline (`speaker_turns`), class → `needs_review`, notifies the teacher, queues `attendance.compute` and `summaries.detect-topics` when those features are on. Retries while Recall is still processing. |

### Status machine

Class: `scheduled → bot_joining → recording → processing → needs_review → ready`, any active state → `failed` /
`cancelled`, `failed → bot_joining | processing` (retry / upload). Recording: `pending → joining → waiting_room →
recording → processing → done`, any → `failed | deleted`. Transitions only move forward; a status change older than
one already applied (out-of-order delivery) only goes to the history. The recording row is locked (`FOR UPDATE`)
while a change is applied, so concurrent webhook jobs can't race. Bot codes → effects: `joining_call`,
`in_call_not_recording`, `recording_permission_allowed` → joining; `in_waiting_room` → waiting room;
`in_call_recording` → recording; `recording_permission_denied` → note; `call_ended` → processing (or failed when it
never recorded, with the sub code's plain reason: "The bot waited in the waiting room but nobody let it in.",
"The meeting had not started…"); `fatal` → failed unless it was recording (media is recovered and `done` follows);
`done` → import. Breakout-room and unknown codes are ignored (sub codes are an open set).

### Uploads: transcription

Recall.ai only transcribes recordings its bots made (`POST /api/v1/recording/{id}/create_transcript/` takes a Recall
recording id), so uploads go through a `Transcriber` interface (`server/transcriber.ts`). With `RECALL_PROVIDER=fake` a
deterministic transcript is produced; otherwise there is none yet and the upload is saved and playable without one. Uploads have speakers but no join/leave times, so attendance stays manual for them.

## Data

`recordings` (+ `meetingUrl`, `sourceFilename`, `lastSyncedAt`, `importedAt`), `transcript_segments`, `participants`
(+ `matchMethod`, `matchConfidence`, `suggestedStudentId`), `speaker_turns` (new: one row per speaking turn from Recall's
speaker timeline, `spk_` ids; uploads and older imports have none and "Who talked when" falls back to transcript
lines — `loadSpeakerLanes(recordingId)`). One current recording per class (older ones become
`deleted` when replaced). Recall media stays at Recall (presigned URL fetched when the page renders); uploads are our
files (`/api/files/<id>?disposition=inline`; students get read access through `manifest.fileAccess` once the class is
shared with their batch).

## UI

- Class tab **Recording** (teacher): before the class — "Record this class" (send the bot now) + "Upload a recording";
  scheduled bot — when it joins + timeline; live — steps Bot joining → Recording → Processing → Your review, what is
  happening ("…is in the waiting room. Let it in"), "Stop recording", bot status timeline, auto-refresh; failed —
  plain reason + "Try again" + "Upload instead"; done — player (video, or a transcript-driven replay when there is no
  media file) with scrubber, speed, "Who spoke" shares, "Who talked when" speaker lanes (one lane per speaker, teacher
  first in the accent colour, click a bar to seek; `SpeakerLanes` from `@/features/recording/ui`), download, searchable transcript with speaker filter, bot status
  timeline, replace the recording.
- Class tab **Recording** (student): the replay once the class is shared.
- Public UI entry for dependants: `@/features/recording/ui` (player, transcript, live card, helpers).

## Jobs

`recording.webhook`, `recording.schedule-bot`, `recording.sweep-bots`, `recording.sync-bot`, `recording.import`,
`recording.transcribe-upload` (all `feature: 'recording'`), `recording.reconcile` (platform-level sweep).
`recording.schedule-bot`, `recording.sweep-bots` and `recording.webhook` are `alwaysRun`: bot **removal** happens even
when recording is off or the teacher lost access; only creating a bot (and processing a webhook) re-checks
`recording` + access for the class's teacher.
**Integration for scheduling:** enqueue `recording.schedule-bot` `{ classId }` after create (when recording is on),
and always after reschedule / cancel / a changed meeting link (as the class's teacher).
**Switches:** turning recording (or scheduling) off on the platform, in an institute policy or in a teacher's
selection, removing a teacher from an institute and suspending a user or institute queue `recording.sweep-bots`
(`_platform`'s `sweepAfterAccessChange`); the 15-minute reconcile sweeps as well.

## Gating

Tabs via `classTabs` (filtered by the engine) and re-checked in the tab (`FeatureOffState`); actions
`defineAction({ feature: 'recording' })`; webhook route refuses only when recording is platform-`off` (beta teachers get webhooks) + job re-check for the
owning teacher (skipped when off) + feature check in `processWebhookEvent`; `reconcileScheduledBot` removes bots when
the feature is off; notifications `feature: 'recording'`; assistant tools `recording_*`; file access only for students
with the recording student side on. Usage: `recording.completed` (quantity = minutes), `recording.bot_recording`,
`recording.bot_sent`, `recording.record_by_link`, `recording.uploaded`.

## Assistant tools

`recording_class_status` (read), `recording_search_transcripts` (read, "what did I say about Dijkstra?"),
`recording_send_bot_now` (action).

## Tests

`server/status-machine.test.ts` (transitions, illegal transitions, bot codes, failure copy, participant stats),
`speaker-lanes.integration.test.ts` (timeline → turns, merge, lanes teacher first, transcript fallback, feature off,
other workspace), `recording.integration.test.ts` (schedule/reschedule/cancel, webhook signature valid/invalid/replay, duplicate
delivery, full lifecycle to `needs_review` with transcript/participants/attendance/topics, out-of-order delivery,
not-let-in failure + retry, feature off → job skipped, platform off → 403, polling, record by link, link validation,
upload transcription, tenancy, gating), `recall-off.integration.test.ts` (no key: no bot anywhere, uploads still
work), `extension.integration.test.ts` (Drive, folders, recording, playback ranges, sharing, other workspace, off),
`desktop.integration.test.ts` (what the app may fetch and send), `speakers.test.ts` (words to speakers),
`tests/unit/recorder.test.ts` (who spoke when), `tests/recorder/run.mjs` (the real extension in Chromium).

## Notes for development

- The fake provider is in memory: after a dev-server restart, bots it created are gone (the next poll marks the
  recording failed — "The recording bot is no longer available" — and "Try again" sends a new one). Its id counter
  restarts too; stale ids are cleared when a new fake bot reuses one.
- Seeded classes use meeting links like `https://meet.google.com/abc-1004-xyz`, which are not valid Meet codes, so
  their bots are not scheduled; type a valid link (e.g. `https://meet.google.com/gph-twob-ell`) in "Send the bot now".

## Prototype parity

| Prototype screen | Route / component | Status |
|---|---|---|
| Class live card (`teacher/20-classes.js` liveInner: steps, joining copy, recording pill, processing) | Recording tab live state (`LiveStatusCard`) | done |
| Scheduled class "joins at … and records the class" | Recording tab before the class | done |
| Start class now (demo) | "Send the bot now" (real ad-hoc bot) | done |
| Media player (`core/40-media.js`: stage with speaker tiles + captions, scrubber with topic segments, markers, hover tip, keyboard slider, speed) | `MediaPlayer` | done (real `<video>` when media exists) |
| Searchable transcript, click to play, copy | `TranscriptPanel` (+ speaker filter) | done |
| Per-line transcript comments / threads | `TranscriptPanel` `lineAction` / `lineBelow` + class_qa comment threads | done (owned by class_qa) |
| Speaker lanes "Who talked when" | `SpeakerLanes` under the player (Recording tab and teacher Summary tab) | done |
| Upload flow (Uploading → Transcribing → Processing → Your review) | Upload card + live steps | done |
