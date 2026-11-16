import 'server-only';

/**
 * Public API of the summaries feature (server-side). Other features may import only from here and must list
 * `summaries` in manifest.dependsOn (class_qa does) or check isEnabled() first.
 * Re-exports the class access helpers of `recording` so dependants of summaries don't need a second dependency.
 */
export { manifest } from './manifest';
export { detectTopicsJob, generateSummaryJob } from './jobs';
export {
  currentRecording,
  loadStudentClass,
  loadTeacherClass,
  teacherContextForTab,
  type ClassRow,
} from '@/features/recording';
export {
  classesToReview,
  getStudentSummary,
  getTeacherSummary,
  publishSummary,
  regenerate,
  sectionsOf,
  type MomentView,
  type QuestionMarker,
  type StudentSummaryData,
  type TeacherSummaryData,
  type TopicView,
} from './server/service';
export { chunkTranscript } from './server/chunking';
