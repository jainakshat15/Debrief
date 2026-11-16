/**
 * Public API of `scheduling`. Other features may import only from here (and must list `scheduling` in
 * manifest.dependsOn or check isEnabled() first). Types and server functions only — never components.
 *
 *   getClass(ctx, classId)            one class (teacher or student context), NOT_FOUND across tenants
 *   listClasses(ctx, filter)          the teacher's classes in the active workspace
 *   listStudentClasses(ctx, filter)   a student's classes across workspaces
 *   markClassStatus({ orgId, classId, to, from?, reason?, endedAt?, db? })   the only way to change a class status
 *   createClass / prepareClass + insertPreparedClasses + announcePreparedClasses   (planner, assistant)
 *   getClassTabs(effective, audience) the class page tab registry (see ./class-tabs.ts)
 */
export { manifest } from './manifest';
export {
  getClass,
  hydrateClasses,
  listClasses,
  listStudentClasses,
  loadClassRow,
  scheduleFormOptions,
  type ClassDetail,
  type ClassInviteRow,
  type ClassListFilter,
  type ClassRow,
  type ClassSummary,
  type ScheduleFormOptions,
} from './server/queries';
export { markClassStatus, type MarkClassStatusInput } from './server/status';
export {
  announcePreparedClasses,
  batchNameMap,
  cancelClass,
  checkClashes,
  createClass,
  insertPreparedClasses,
  inviteMore,
  prepareClass,
  rescheduleClass,
  startClassNow,
  type StartClassNowResult,
  respondToInvite,
  updateClass,
  type CreateClassResult,
  type OccurrenceCheck,
  type PreparedClass,
} from './server/service';
export { slotsBetween } from './server/service';
export { createRecordedClass, type RecordedClassInput } from './server/recorded';
export { CLASS_TRANSITIONS, canTransition, classPhase, joinWindow, type ClassPhase } from './lib/status';
export { clashesFor, hasBlockingClash, overlaps, type Clash, type ClashKind, type Slot } from './lib/clash';
export { addDaysToKey, expandWeekly, wallClock, weekdayOf, type Occurrence, type WeeklyRule } from './lib/recurrence';
export { getClassTabs, pickClassTab, tabSlug, type ResolvedClassTab } from './class-tabs';
export type { CreateClassInput } from './schemas';
export { recordSummaryRead, SUMMARY_READ_EVENT } from './server/summary-read';
