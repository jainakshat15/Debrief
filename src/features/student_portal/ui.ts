/**
 * React components of the student portal that other features and routes render (index.ts exports no components: it
 * is loaded by jobs, the worker and the seed outside Next.js).
 *
 * - `guardPage` / `FeatureOff` — the /learn page guard.
 * - `ClassSharedWithYou` / `ClassGlance` — the student class page Overview blocks (rendered by scheduling).
 * - `ClassProgressMeter` / `ClassDoneBar` — "n of m done in this class" for the class page header and class cards.
 */
export { guardPage, FeatureOff } from './components/guard';
export { ClassDoneBar, ClassGlance, ClassProgressMeter, ClassSharedWithYou } from './components/class-overview';
