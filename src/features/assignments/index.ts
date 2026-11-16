/**
 * Public API of this module. Other features may import only from here (and must list this feature in
 * manifest.dependsOn or check isEnabled() first). Export types and server functions only — never components.
 */
export { manifest } from './manifest';
export { gradingQueue, workToGradeSummary, type GradingQueueItem } from './server/grading';
export { workState, submissionWindow, applyLatePenalty, type WorkState } from './policy';
export { listStudentWork, studentAssignment, studentMarks } from './server/student';
export {
  classWorkGrid,
  listAssignmentOverview,
  type AssignmentOverviewRow,
  type ClassWorkCell,
  type ClassWorkGrid,
} from './server/overview';
