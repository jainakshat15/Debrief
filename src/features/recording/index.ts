import 'server-only';

/**
 * Public API of the recording feature (server-side). Other features may import only from here (and must list
 * `recording` in manifest.dependsOn or check isEnabled() first). Client components: `@/features/recording/ui`.
 *
 * Integration for the scheduling feature (optional, no import needed): after creating, rescheduling or cancelling a
 * class, `enqueue('recording.schedule-bot', { classId }, { orgId, teacherId })`. A 15-minute reconcile job also
 * catches classes it missed.
 */
export { manifest } from './manifest';
export {
  recordingWebhookJob,
  scheduleBotJob,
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
  playbackFor,
  recordingStatusFor,
  searchTranscripts,
  toRecordingView,
  type ParticipantView,
  type PlaybackSource,
  type RecordingView,
  type SegmentView,
} from './server/queries';
export { recordAdHoc, sendBotToClass, uploadNewClass } from './server/adhoc';
export { teacherContextForTab } from './server/context';
export { reconcileScheduledBot, type RecordingRow } from './server/bot';
