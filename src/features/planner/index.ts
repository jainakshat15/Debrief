/**
 * Public API of `planner` (depends on `scheduling` and `syllabus`). Types and server functions only.
 *
 *   proposePlan(ctx, input)   rows for a chapter over chosen weekdays (optionally AI-ordered), with checks
 *   schedulePlan(ctx, input)  schedules ready rows of a saved plan as classes in one transaction
 */
export { manifest } from './manifest';
export {
  addHoliday,
  archivePlan,
  checkPlanRows,
  getPlan,
  listHolidays,
  listPlans,
  plannedRowsBetween,
  proposePlan,
  removeHoliday,
  savePlan,
  schedulePlan,
  type SchedulePlanResult,
} from './server/service';
export type { Holiday, PlanRow, PlanSummary, RowCheck, RowProblem } from './types';
