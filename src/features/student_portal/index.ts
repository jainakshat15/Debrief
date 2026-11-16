/**
 * Public API of the student portal (server functions and types only; components are in `./ui`).
 *
 * - `deliverToStudents()` — the way every feature reaches students: in-app (+ email per preferences) when the teacher
 *   has the portal on, email-only when it is off or the student has no account yet.
 * - `portalOwners(ctx, feature)` — the student's teachers for whom `feature` (student side) and the portal are on.
 *   Student home widgets must scope their data to these teachers (see docs/features/student_portal.md).
 */
export { manifest } from './manifest';
export { deliverToStudents, type DeliverToStudentsInput, type DeliverToStudentsResult } from './server/deliver';
export { portalOwners, type Owner } from './server/home';
