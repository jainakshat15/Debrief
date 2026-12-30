import { describe, expect, it } from 'vitest';
import { dependantsOf, FEATURE_CATALOG, withDependencies } from './catalog';
import { FEATURE_KEYS, FEATURE_STATUSES, type FeatureKey, type FeatureStatus } from './keys';
import {
  dependantsToDeselect,
  FEATURE_TOPO_ORDER,
  resolveFeatures,
  studentSide,
  validateSelection,
  type FeatureResolutionInput,
  type PlatformFeatureState,
} from './resolve';

const ALL_ON: Partial<Record<FeatureKey, PlatformFeatureState>> = Object.fromEntries(
  FEATURE_KEYS.map((k) => [k, { status: 'on', betaUserIds: [], betaOrgIds: [] }]),
);

function input(overrides: Partial<FeatureResolutionInput> = {}): FeatureResolutionInput {
  return {
    userId: 'usr_t',
    org: { id: 'org_p', type: 'personal' },
    platform: ALL_ON,
    institutePolicy: {},
    selection: FEATURE_KEYS,
    ...overrides,
  };
}

describe('catalog', () => {
  it('has a valid acyclic dependency graph in topological order', () => {
    expect(FEATURE_TOPO_ORDER).toHaveLength(FEATURE_KEYS.length);
    const pos = new Map(FEATURE_TOPO_ORDER.map((k, i) => [k, i]));
    for (const k of FEATURE_KEYS) {
      for (const d of FEATURE_CATALOG[k].dependsOn) expect(pos.get(d)!).toBeLessThan(pos.get(k)!);
    }
  });

  it('closes selections over dependencies and finds dependants', () => {
    expect(withDependencies(['class_qa'])).toEqual(['scheduling', 'recording', 'summaries', 'class_qa']);
    expect(withDependencies(['planner'])).toEqual(['scheduling', 'syllabus', 'planner']);
    expect(dependantsOf('recording')).toEqual(['attendance', 'summaries', 'class_qa']);
    expect(dependantsOf('assistant')).toEqual([]);
  });
});

describe('resolveFeatures — single feature, every switch combination', () => {
  // A feature with no dependencies so only the three switches matter.
  const key: FeatureKey = 'messaging';
  const orgTypes = ['personal', 'institute'] as const;
  const policies = [undefined, true, false] as const;
  const selections = [true, false] as const;
  const betaMembership = ['none', 'user', 'org'] as const;

  for (const status of FEATURE_STATUSES) {
    for (const orgType of orgTypes) {
      for (const policy of policies) {
        for (const selected of selections) {
          for (const beta of betaMembership) {
            const name = `${status} / ${orgType} / policy=${String(policy)} / selected=${selected} / beta=${beta}`;
            it(name, () => {
              const platformState: PlatformFeatureState = {
                status: status as FeatureStatus,
                betaUserIds: beta === 'user' ? ['usr_t'] : [],
                betaOrgIds: beta === 'org' ? ['org_x'] : [],
              };
              const r = resolveFeatures(
                input({
                  org: { id: 'org_x', type: orgType },
                  platform: { ...ALL_ON, [key]: platformState },
                  institutePolicy: policy === undefined ? {} : { [key]: policy },
                  selection: selected ? [key] : [],
                }),
              );
              const platformOk = status === 'on' || (status === 'beta' && beta !== 'none');
              const instituteOk = orgType === 'personal' || policy !== false;
              const expected = platformOk && instituteOk && selected;
              expect(r.effective.has(key)).toBe(expected);
              expect(r.available.has(key)).toBe(platformOk && instituteOk);
              const state = r.states[key];
              if (!platformOk) expect(state.reason).toBe(status === 'off' ? 'platform_off' : 'not_in_beta');
              else if (!instituteOk) expect(state.reason).toBe('institute_blocked');
              else if (!selected) expect(state.reason).toBe('not_selected');
              else expect(state.reason).toBeNull();
            });
          }
        }
      }
    }
  }
});

describe('resolveFeatures — AI features', () => {
  it('says the institute blocks one, not that it needs an AI', () => {
    const blocked = (ownAi: boolean) =>
      resolveFeatures(
        input({
          org: { id: 'org_x', type: 'institute' },
          platform: { ...ALL_ON, summaries: { status: 'off', betaUserIds: [], betaOrgIds: [] } },
          institutePolicy: { summaries: false },
          ownAi,
        }),
      ).states.summaries.reason;
    expect(blocked(false)).toBe('institute_blocked');
    expect(blocked(true)).toBe('institute_blocked');
  });
});

describe('resolveFeatures — dependencies', () => {
  it('turns off dependants when a dependency is off at platform level', () => {
    const r = resolveFeatures(
      input({ platform: { ...ALL_ON, recording: { status: 'off', betaUserIds: [], betaOrgIds: [] } } }),
    );
    expect(r.effective.has('recording')).toBe(false);
    for (const k of ['attendance', 'summaries', 'class_qa'] as const) {
      expect(r.effective.has(k)).toBe(false);
      expect(r.available.has(k)).toBe(false);
      expect(r.states[k].reason).toBe('dependency_unavailable');
    }
    expect(r.states.attendance.missingDependencies).toEqual(['recording']);
    expect(r.effective.has('scheduling')).toBe(true);
  });

  it('turns off dependants when the teacher did not select the dependency', () => {
    const r = resolveFeatures(input({ selection: ['summaries', 'class_qa'] }));
    expect(r.effective.size).toBe(0);
    expect(r.states.summaries.reason).toBe('dependency_off');
    expect(r.states.summaries.missingDependencies).toEqual(['recording']);
    expect(r.states.class_qa.missingDependencies).toEqual(['summaries']);
    expect(r.available.has('class_qa')).toBe(true);
  });

  it('blocks transitively through an institute policy', () => {
    const r = resolveFeatures(
      input({ org: { id: 'org_i', type: 'institute' }, institutePolicy: { scheduling: false } }),
    );
    for (const k of ['scheduling', 'planner', 'recording', 'attendance', 'summaries', 'class_qa'] as const) {
      expect(r.effective.has(k)).toBe(false);
    }
    expect(r.states.scheduling.reason).toBe('institute_blocked');
    expect(r.effective.has('quizzes')).toBe(true);
  });

  it('ignores institute policy in personal workspaces', () => {
    const r = resolveFeatures(input({ institutePolicy: { scheduling: false } }));
    expect(r.effective.has('scheduling')).toBe(true);
  });

  it('treats a missing platform row as off and no workspace as platform-only', () => {
    const r = resolveFeatures(input({ platform: {}, org: null }));
    expect(r.effective.size).toBe(0);
    const r2 = resolveFeatures(input({ org: null }));
    expect(r2.effective.size).toBe(FEATURE_KEYS.length);
  });

  it('beta allow-list by org applies only in that workspace', () => {
    const platform = {
      ...ALL_ON,
      quizzes: { status: 'beta' as const, betaUserIds: [], betaOrgIds: ['org_a'] },
    };
    expect(
      resolveFeatures(input({ platform, org: { id: 'org_a', type: 'institute' } })).effective.has('quizzes'),
    ).toBe(true);
    expect(
      resolveFeatures(input({ platform, org: { id: 'org_b', type: 'institute' } })).effective.has('quizzes'),
    ).toBe(false);
  });
});

describe('validateSelection', () => {
  const available = new Set<FeatureKey>(FEATURE_KEYS.filter((k) => k !== 'syllabus'));

  it('adds dependencies with a note', () => {
    const v = validateSelection(['class_qa'], new Set(FEATURE_KEYS));
    expect(v.ok).toBe(true);
    expect(v.selection).toEqual(['scheduling', 'recording', 'summaries', 'class_qa']);
    expect(v.added).toEqual(['scheduling', 'recording', 'summaries']);
  });

  it('rejects features (and required dependencies) that are not available', () => {
    const v = validateSelection(['planner'], available);
    expect(v.ok).toBe(false);
    expect(v.rejected).toEqual(['syllabus']);
  });

  it('lists dependants to deselect with a dependency', () => {
    expect(
      dependantsToDeselect('recording', ['scheduling', 'recording', 'summaries', 'class_qa', 'quizzes']),
    ).toEqual(['summaries', 'class_qa']);
  });
});

describe('studentSide', () => {
  it('keeps only student-facing features and reports the portal', () => {
    const s = studentSide(new Set<FeatureKey>(['planner', 'quizzes', 'dashboard', 'student_portal']));
    expect([...s.features].sort()).toEqual(['quizzes', 'student_portal']);
    expect(s.portal).toBe(true);
    expect(studentSide(new Set<FeatureKey>(['quizzes'])).portal).toBe(false);
  });

  it('shows nothing in the portal when the teacher has the portal off, but keeps email delivery', () => {
    const s = studentSide(new Set<FeatureKey>(['quizzes', 'assignments']));
    expect(s.portal).toBe(false);
    expect(s.features.size).toBe(0);
    expect([...s.deliverable].sort()).toEqual(['assignments', 'quizzes']);
  });
});
