import { describe, expect, it } from 'vitest';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, isFeatureKey, type FeatureKey } from '@/lib/features/keys';
import type { ContributionKind } from '@/lib/features/types';
import { allAssistantTools, assistantToolsFor } from './assistant-tools';
import { jobRegistry } from './jobs';
import {
  allModules,
  coreModules,
  featureManifests,
  getContributions,
  getManifest,
  getNav,
  isModuleOn,
  loadAssistantToolsFor,
} from './registry';
import { featureSeeds } from './seeds';

const ALL: ReadonlySet<FeatureKey> = new Set(FEATURE_KEYS);
const NONE: ReadonlySet<FeatureKey> = new Set();

describe('feature registry', () => {
  it('has a manifest for every feature key that matches the catalog', () => {
    for (const key of FEATURE_KEYS) {
      const m = getManifest(key);
      const def = FEATURE_CATALOG[key];
      expect(m.key).toBe(key);
      expect(m.name).toBe(def.name);
      expect(m.description).toBe(def.description);
      expect(m.category).toBe(def.category);
      expect(m.dependsOn).toEqual(def.dependsOn);
      expect(m.defaultPricePaise).toBe(def.defaultPricePaise);
      expect(m.teacherFacing).toBe(def.teacherFacing);
      expect(m.studentFacing).toBe(def.studentFacing);
      expect(m.studentBenefit).toBe(def.studentBenefit);
    }
    expect(Object.keys(featureManifests).sort()).toEqual([...FEATURE_KEYS].sort());
  });

  it('declares only valid dependencies', () => {
    for (const m of Object.values(featureManifests)) {
      for (const d of m.dependsOn) expect(isFeatureKey(d)).toBe(true);
    }
  });

  it('has the two always-on core modules', () => {
    expect(coreModules.map((m) => m.key)).toEqual(['_platform', '_admin']);
    expect(isModuleOn('_platform', NONE)).toBe(true);
    expect(isModuleOn('_admin', NONE)).toBe(true);
    expect(isModuleOn('quizzes', NONE)).toBe(false);
    expect(isModuleOn('quizzes', new Set<FeatureKey>(['quizzes']))).toBe(true);
  });

  it('uses unique nav ids per audience', () => {
    for (const audience of ['teacher', 'student', 'admin', 'institute'] as const) {
      const ids = allModules.flatMap((m) => (m.nav?.[audience] ?? []).map((n) => n.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('hides nav of features that are not effective and always shows core nav', () => {
    const none = getNav('teacher', NONE).map((n) => n.id);
    expect(none).toContain('_platform.batches');
    expect(none).toContain('_platform.settings');
    expect(none).not.toContain('scheduling.classes');

    const some = getNav('teacher', new Set<FeatureKey>(['scheduling'])).map((n) => n.id);
    expect(some).toContain('scheduling.classes');
    expect(some).not.toContain('quizzes.quizzes');

    const all = getNav('teacher', ALL);
    expect(all[0]?.id).toBe('dashboard.home');
    const orders = all.map((n) => n.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));

    expect(getNav('admin', NONE).map((n) => n.id)).toContain('_admin.features');
    expect(getNav('student', new Set<FeatureKey>(['student_portal'])).map((n) => n.id)).toContain(
      'student_portal.home',
    );
  });

  it('filters contributions by effective features and audience, sorted by order', () => {
    expect(getContributions(NONE, 'classTabs')).toEqual([]);
    const teacherTabs = getContributions(ALL, 'classTabs', { audience: 'teacher' });
    expect(teacherTabs.every((t) => t.audience === 'teacher')).toBe(true);
    expect(teacherTabs.map((t) => t.id)).toEqual(
      expect.arrayContaining([
        'summaries.summary',
        'recording.recording',
        'class_qa.questions',
        'attendance.attendance',
      ]),
    );
    expect(teacherTabs.map((t) => t.order)).toEqual(
      [...teacherTabs.map((t) => t.order)].sort((a, b) => a - b),
    );
    const studentTabs = getContributions(new Set<FeatureKey>(['recording']), 'classTabs', {
      audience: 'student',
    });
    expect(studentTabs.map((t) => t.id)).toEqual(['recording.recording-student']);
    expect(studentTabs[0]?.module).toBe('recording');

    const counters = getContributions(ALL, 'dashboardWidgets').filter((w) => w.kind === 'counter');
    expect(counters.map((c) => c.id)).toEqual([
      'assignments.work-to-grade',
      'summaries.classes-to-review',
      'messaging.waiting-for-reply',
      'student_insights.falling-behind',
    ]);

    const settings = getContributions(NONE, 'settingsSections').map((s) => s.id);
    expect(settings).toEqual([
      '_platform.profile',
      '_platform.features',
      '_platform.ai',
      '_platform.context',
      '_platform.app',
      '_platform.workspaces',
      '_platform.account',
    ]);
  });

  it('resolves every lazy contribution to a default-exported component', async () => {
    const kinds: ContributionKind[] = [
      'classTabs',
      'dashboardWidgets',
      'studentHomeWidgets',
      'settingsSections',
    ];
    const loaders: (() => Promise<{ default: unknown }>)[] = [];
    for (const m of allModules) {
      for (const t of m.classTabs ?? []) loaders.push(t.component);
      for (const kind of kinds.slice(1) as Exclude<ContributionKind, 'classTabs'>[]) {
        for (const c of m[kind] ?? []) loaders.push(c.load);
      }
    }
    expect(loaders.length).toBeGreaterThan(10);
    const mods = await Promise.all(loaders.map((load) => load()));
    for (const mod of mods) expect(typeof mod.default).toBe('function');
  }, 120_000);

  it('offers assistant tools only for effective features, with unique names', async () => {
    const loaded = await loadAssistantToolsFor(ALL);
    expect(loaded.length).toBe(allAssistantTools.length);
    expect(new Set(allAssistantTools.map((t) => t.name)).size).toBe(allAssistantTools.length);
    expect(await loadAssistantToolsFor(NONE)).toEqual([]);
    expect(assistantToolsFor(NONE)).toEqual([]);
    for (const tool of assistantToolsFor(ALL)) expect(isFeatureKey(tool.feature)).toBe(true);
    expect(assistantToolsFor(new Set<FeatureKey>(['quizzes'])).every((t) => t.feature === 'quizzes')).toBe(
      true,
    );
  }, 120_000);

  it('registers platform and module jobs', () => {
    expect(jobRegistry.has('recording.webhook')).toBe(true);
    expect(jobRegistry.has('platform.send_email')).toBe(true);
    expect(jobRegistry.has('notifications.send_email')).toBe(true);
    expect(jobRegistry.get('recording.webhook')?.feature).toBe('recording');
  });

  it('lists a seed for every module, core first', () => {
    expect(featureSeeds.map((s) => s.module)).toEqual(['_platform', '_admin', ...FEATURE_KEYS]);
  });
});
