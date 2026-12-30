import 'server-only';

/**
 * Public API of the recording feature (server-side). Other features may import only from here (and must list
 * `recording` in manifest.dependsOn or check isEnabled() first). Client components: `@/features/recording/ui`.
 *
 * Integration for the scheduling feature (optional, no import needed): after creating, rescheduling, editing or
 * cancelling a class, `enqueue('recording.schedule-bot', { classId }, { orgId, teacherId })` — always on cancel and
 * reschedule, even when recording is off (the job removes a bot that is no longer wanted). When recording is turned
 * off at any level, `enqueue('recording.sweep-bots', { orgId?, teacherId? })`. A 15-minute reconcile job also
 * catches anything missed.
 */
export { manifest } from './manifest';
export {
  recordingWebhookJob,
  scheduleBotJob,
  sweepBotsJob,
  syncBotJob,
  importRecordingJob,
  transcribeUploadJob,
  ensureReconciler,
} from './jobs';
export {
  classBatchIds,
  loadStudentClass,
  loadTeacherClass,
  setClassStatus,
  type ClassRow,
} from './server/classes';
export {
  canTransitionClass,
  canTransitionRecording,
  failureMessageFor,
} from './server/status-machine';
export {
  currentRecording,
  getStudentRecordingData,
  getTeacherRecordingData,
  isRecordingSharedWith,
  loadParticipants,
  loadSegments,
  loadSpeakerLanes,
  mergeTurns,
  playbackFor,
  recordingStatusFor,
  searchTranscripts,
  toRecordingView,
  type ParticipantView,
  type PlaybackSource,
  type RecordingView,
  type SegmentView,
  type SpeakerLane,
} from './server/queries';
export { speakerTurnsFrom, type SpeakerTurnInput } from './server/lifecycle';
export {
  completeExtensionRecording,
  extensionSession,
  startExtensionUpload,
  type ExtensionSession,
} from './server/extension';
export {
  noteRecorder,
  recorderSeen,
  recordingSource,
  recordingsToTranscribe,
  saveDesktopTranscript,
} from './server/desktop';
export { recordingMedia } from './server/media';
export { recorderZip } from './server/recorder-package';
export { driveConnectUrl, driveStatus, finishDriveCallback, type DriveStatus } from './server/drive';
export { recordAdHoc, sendBotToClass, uploadNewClass } from './server/adhoc';
export { teacherContextForTab } from './server/context';
export { reconcileScheduledBot, sweepPendingBots, type RecordingRow } from './server/bot';
