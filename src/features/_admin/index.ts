/**
 * Public API of this module. Other features may import only from here (and must list this feature in
 * manifest.dependsOn or check isEnabled() first). Export types and server functions only — never components.
 */
export { manifest } from './manifest';
export { USAGE_EVENTS } from './constants';
export { assertWithinAiBudget, checkAiBudget, type BudgetState } from './server/ai';
