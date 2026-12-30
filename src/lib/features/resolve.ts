import { AI_FEATURES, FEATURE_CATALOG, withDependencies } from './catalog';
import { FEATURE_KEYS, type FeatureKey, type FeatureStatus } from './keys';

/**
 * Pure entitlement core (no I/O). A feature is effective for a teacher in a workspace when:
 *
 *   platform allows it (status `on`, or `beta` with the teacher or workspace allow-listed), or it is an AI feature and
 *   the teacher connected their own AI (`ownAi`)
 *   && (workspace is personal || the institute policy doesn't block it)
 *   && the teacher selected it
 *   && every dependency is effective too.
 */

export interface PlatformFeatureState {
  status: FeatureStatus;
  betaUserIds: readonly string[];
  betaOrgIds: readonly string[];
}

export interface FeatureResolutionInput {
  userId: string;
  /** null = no workspace context (platform-level check only). */
  org: { id: string; type: 'personal' | 'institute' } | null;
  /** Missing key = `off`. */
  platform: Partial<Record<FeatureKey, PlatformFeatureState>>;
  /** Institute policy: missing key = allowed. Ignored for personal workspaces. */
  institutePolicy: Partial<Record<FeatureKey, boolean>>;
  /** The teacher connected their own AI: AI features don't need the platform's. */
  ownAi?: boolean;
  /** The teacher's selection. */
  selection: Iterable<FeatureKey>;
}

export type FeatureBlockReason =
  | 'platform_off'
  | 'not_in_beta'
  | 'institute_blocked'
  | 'dependency_unavailable'
  | 'not_selected'
  | 'dependency_off';

export interface FeatureState {
  key: FeatureKey;
  /** Allowed by the platform (incl. beta allow-list) and the institute, and so are its dependencies: pickable. */
  available: boolean;
  selected: boolean;
  effective: boolean;
  /** Why the feature is not effective (null when effective). */
  reason: FeatureBlockReason | null;
  /** Dependencies that are not effective / not available. */
  missingDependencies: FeatureKey[];
}

export interface FeatureResolution {
  effective: ReadonlySet<FeatureKey>;
  available: ReadonlySet<FeatureKey>;
  states: Readonly<Record<FeatureKey, FeatureState>>;
}

/** Topological order of FEATURE_KEYS (dependencies first). */
export const FEATURE_TOPO_ORDER: readonly FeatureKey[] = (() => {
  const order: FeatureKey[] = [];
  const seen = new Set<FeatureKey>();
  const visiting = new Set<FeatureKey>();
  const visit = (k: FeatureKey) => {
    if (seen.has(k)) return;
    if (visiting.has(k)) throw new Error(`Feature dependency cycle at ${k}`);
    visiting.add(k);
    for (const d of FEATURE_CATALOG[k].dependsOn) visit(d);
    visiting.delete(k);
    seen.add(k);
    order.push(k);
  };
  for (const k of FEATURE_KEYS) visit(k);
  return order;
})();

/** Platform switch only (status + beta allow-list). */
export function platformAllows(
  state: PlatformFeatureState | undefined,
  userId: string,
  orgId: string | null,
): { allowed: boolean; reason: 'platform_off' | 'not_in_beta' | null } {
  if (!state || state.status === 'off') return { allowed: false, reason: 'platform_off' };
  if (state.status === 'on') return { allowed: true, reason: null };
  const inBeta = state.betaUserIds.includes(userId) || (orgId !== null && state.betaOrgIds.includes(orgId));
  return inBeta ? { allowed: true, reason: null } : { allowed: false, reason: 'not_in_beta' };
}

export function resolveFeatures(input: FeatureResolutionInput): FeatureResolution {
  const selection = new Set(input.selection);
  const states = {} as Record<FeatureKey, FeatureState>;
  const available = new Set<FeatureKey>();
  const effective = new Set<FeatureKey>();

  for (const key of FEATURE_TOPO_ORDER) {
    const deps = FEATURE_CATALOG[key].dependsOn;
    const platform =
      input.ownAi && AI_FEATURES.includes(key)
        ? { allowed: true, reason: null }
        : platformAllows(input.platform[key], input.userId, input.org?.id ?? null);
    const instituteBlocked = input.org?.type === 'institute' && input.institutePolicy[key] === false;
    const unavailableDeps = deps.filter((d) => !available.has(d));
    const isAvailable = platform.allowed && !instituteBlocked && unavailableDeps.length === 0;
    if (isAvailable) available.add(key);

    const selected = selection.has(key);
    const offDeps = deps.filter((d) => !effective.has(d));
    let reason: FeatureBlockReason | null = null;
    // Connecting an AI wouldn't help here: say who blocks it.
    if (instituteBlocked && AI_FEATURES.includes(key)) reason = 'institute_blocked';
    else if (!platform.allowed) reason = platform.reason;
    else if (instituteBlocked) reason = 'institute_blocked';
    else if (unavailableDeps.length) reason = 'dependency_unavailable';
    else if (!selected) reason = 'not_selected';
    else if (offDeps.length) reason = 'dependency_off';

    const isEffective = reason === null;
    if (isEffective) effective.add(key);
    states[key] = {
      key,
      available: isAvailable,
      selected,
      effective: isEffective,
      reason,
      missingDependencies: reason === 'dependency_unavailable' ? unavailableDeps : offDeps,
    };
  }
  return { effective, available, states };
}

export interface SelectionValidation {
  /** The requested keys plus every dependency, in catalog order. */
  selection: FeatureKey[];
  /** Dependencies added automatically (for the "we also selected…" note). */
  added: FeatureKey[];
  /** Keys (requested or required as a dependency) that are not available to this teacher. */
  rejected: FeatureKey[];
  ok: boolean;
}

/** Closes a requested selection over dependencies and checks it against what's available. */
export function validateSelection(
  requested: Iterable<FeatureKey>,
  available: ReadonlySet<FeatureKey>,
): SelectionValidation {
  const req = new Set(requested);
  const selection = withDependencies(req);
  const added = selection.filter((k) => !req.has(k));
  const rejected = selection.filter((k) => !available.has(k));
  return { selection, added, rejected, ok: rejected.length === 0 };
}

/** Features that must be deselected along with `key` (dependants currently in the selection). */
export function dependantsToDeselect(key: FeatureKey, selection: Iterable<FeatureKey>): FeatureKey[] {
  const sel = new Set(selection);
  const out = new Set<FeatureKey>();
  let changed = true;
  const removed = new Set<FeatureKey>([key]);
  while (changed) {
    changed = false;
    for (const k of FEATURE_KEYS) {
      if (!sel.has(k) || removed.has(k)) continue;
      if (FEATURE_CATALOG[k].dependsOn.some((d) => removed.has(d))) {
        removed.add(k);
        out.add(k);
        changed = true;
      }
    }
  }
  return FEATURE_KEYS.filter((k) => out.has(k));
}

/**
 * Student side of a teacher's effective set.
 * - `features`: what the teacher's students may see and use **in the portal** (`/learn`, files, notifications). Empty
 *   when the teacher has `student_portal` off — every student-side read goes through this.
 * - `deliverable`: student-facing features regardless of the portal, for email-only delivery (`deliverToStudents`).
 * - `portal`: false = email-only delivery.
 */
export function studentSide(effective: ReadonlySet<FeatureKey>): {
  features: Set<FeatureKey>;
  deliverable: Set<FeatureKey>;
  portal: boolean;
} {
  const deliverable = new Set<FeatureKey>();
  for (const k of effective) if (FEATURE_CATALOG[k].studentFacing) deliverable.add(k);
  const portal = effective.has('student_portal');
  return { features: portal ? new Set(deliverable) : new Set(), deliverable, portal };
}
