/**
 * Public API of the student portal.
 *
 * - `deliverToStudents()` — the way every feature reaches students: in-app (+ email per preferences) when the teacher
 *   has the portal on, email-only when it is off or the student has no account yet.
 * - `ClassSharedWithYou` / `ClassGlance` — the student class page Overview blocks (rendered by scheduling).
 * - `ClassProgressMeter` / `ClassDoneBar` — "n of m done in this class" for the class page header and class cards.
 * - `portalOwners(ctx, feature)` — the student's teachers for whom `feature` (student side) and the portal are on.
 *   Student home widgets must scope their data to these teachers (see docs/features/student_portal.md).
 */
export { manifest } from './manifest';
export { deliverToStudents, type DeliverToStudentsInput, type DeliverToStudentsResult } from './server/deliver';
export { portalOwners, type Owner } from './server/home';
export { guardPage, FeatureOff } from './components/guard';
export { ClassDoneBar, ClassGlance, ClassProgressMeter, ClassSharedWithYou } from './components/class-overview';
