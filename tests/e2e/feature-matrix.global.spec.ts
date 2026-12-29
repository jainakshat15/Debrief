import { expect, test, type Browser, type Page } from '@playwright/test';
import { featureManifests } from '@/features/registry';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import { ACCOUNTS, asUser } from './helpers';

/**
 * Feature matrix, browser half (the action/route/job/tool half is tests/unit/feature-matrix.test.ts).
 *
 * For each of the 18 features, at each switch — platform (admin console), institute (BrightPath owner's policy) and
 * teacher (Elena's own Settings → Features) — turn it off and check what people see: its nav items are gone for the
 * teacher and the students, its pages render the "isn't turned on" state (or are gone for students), its class tabs
 * and its extra surfaces (bell, assistant launcher, dashboard counters, student portal) disappear; then turn it back
 * on and check everything is back as before (data is kept while off).
 *
 * Nav items and class tabs come from the module registry, so a new feature is covered without editing this file.
 * Global project: platform and institute switches affect everyone, so this runs alone after the parallel projects.
 */
// Not `serial`: one failing feature must not skip the rest. The global project runs one worker, in file order.
test.describe.configure({ timeout: 180_000 });

type Level = 'platform' | 'institute' | 'teacher';
const OFF_STATE = /isn[’']t turned on|couldn[’']t find that page|We couldn[’']t find/i;

/** Who is checked at each level: institute = BrightPath (Priya owns it, Aarav studies there); teacher = Elena + Riya. */
const PEOPLE: Record<Level, { teacher: string; student: string }> = {
  platform: { teacher: ACCOUNTS.priya, student: ACCOUNTS.aarav },
  institute: { teacher: ACCOUNTS.priya, student: ACCOUNTS.aarav },
  teacher: { teacher: ACCOUNTS.elena, student: ACCOUNTS.riya },
};

/** Extra surfaces a feature owns beyond nav items and class tabs (checked on the teacher's or student's home). */
const EXTRA: Partial<
  Record<FeatureKey, { teacher?: (p: Page) => ReturnType<Page['getByRole']>; studentHome?: RegExp }>
> = {
  notifications: { teacher: (p) => p.getByRole('button', { name: /^Notifications/ }) },
  assistant: { teacher: (p) => p.getByRole('button', { name: 'Assistant', exact: true }) },
  dashboard: { teacher: (p) => p.getByRole('link', { name: /^Work to grade/ }) },
  student_portal: { studentHome: /Your teacher shares by email/ },
};

const navOf = (key: FeatureKey, audience: 'teacher' | 'student') =>
  featureManifests[key].nav?.[audience] ?? [];
const tabsOf = (key: FeatureKey, audience: 'teacher' | 'student') =>
  (featureManifests[key].classTabs ?? []).filter((t) => t.audience === audience).map((t) => t.label);

const mainNav = (p: Page) => p.getByRole('navigation', { name: 'Main' });
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A nav link by its label; the accessible name may end with a count badge ("Classes 9", "Assignments 4 to grade"). */
const navLink = (p: Page, label: string) =>
  mainNav(p).getByRole('link', { name: new RegExp(`^${escapeRe(label)}(?![A-Za-z])`) });

let admin: Page;
const teachers: Partial<Record<string, Page>> = {};
const students: Partial<Record<string, Page>> = {};
const classPage: Partial<Record<string, { teacher: string; student: string }>> = {};

async function page(browser: Browser, email: string, cache: Partial<Record<string, Page>>) {
  cache[email] ??= await asUser(browser, email);
  return cache[email] as Page;
}

/** A recorded class of the teacher's (seeded), for the class-tab checks. */
async function findClass(teacher: Page, student: Page, email: string) {
  if (classPage[email]) return classPage[email];
  await student.goto('/learn/classes');
  const href = await student
    .getByRole('main')
    .getByRole('link', { name: /Graphs Deep-Dive|Persuasive writing/ })
    .first()
    .getAttribute('href');
  const id = href?.split('/').pop()?.split('?')[0];
  classPage[email] = { teacher: `/teach/classes/${id}`, student: `/learn/classes/${id}` };
  void teacher;
  return classPage[email];
}

async function setPlatform(key: FeatureKey, on: boolean) {
  const name = FEATURE_CATALOG[key].name;
  await admin.goto('/admin/features');
  const radio = admin
    .getByRole('radiogroup', { name: `Status of ${name}` })
    .getByRole('radio', { name: on ? 'On' : 'Off' });
  if ((await radio.getAttribute('data-state')) === 'on') return;
  await radio.click();
  await admin
    .getByRole('alertdialog')
    .getByRole('button', { name: on ? 'Turn on' : 'Turn off' })
    .click();
  await expect(admin.getByText(`${name} is now ${on ? 'on' : 'off'}`).first()).toBeVisible();
}

async function setInstitute(owner: Page, key: FeatureKey, allowed: boolean) {
  const name = FEATURE_CATALOG[key].name;
  await owner.goto('/institute/brightpath-academy/features');
  const toggle = owner.getByRole('switch', { name: `Allow ${name}` });
  await expect(toggle).toBeVisible();
  if ((await toggle.isChecked()) === allowed) return;
  await toggle.click();
  const confirm = owner.getByRole('alertdialog');
  if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button').last().click();
  await expect(toggle).toBeChecked({ checked: allowed });
}

const featureBox = (teacher: Page, key: FeatureKey) =>
  teacher.getByRole('checkbox', {
    name: new RegExp(`^${escapeRe(FEATURE_CATALOG[key].name)} (₹|Free)`),
  });

/** The teacher's selection before a feature was switched off (turning one off also drops its dependants). */
let teacherSelectionBefore: FeatureKey[] | null = null;

async function setTeacher(teacher: Page, key: FeatureKey, on: boolean) {
  await teacher.goto('/teach/settings');
  await teacher.getByRole('tab', { name: 'Features and billing' }).click();
  const box = featureBox(teacher, key);
  await expect(box).toBeVisible();
  // Switching on restores everything that was on before (dependants included), not just this feature.
  const wanted = on ? [...new Set([...(teacherSelectionBefore ?? []), key])] : [key];
  if (!on) {
    teacherSelectionBefore = [];
    for (const k of FEATURE_KEYS) {
      const b = featureBox(teacher, k);
      if ((await b.count()) && (await b.isChecked())) teacherSelectionBefore.push(k);
    }
  }
  let changed = false;
  for (const k of wanted) {
    const b = featureBox(teacher, k);
    if (!(await b.count()) || (await b.isChecked()) === on) continue;
    await b.click();
    changed = true;
    const confirm = teacher.getByRole('alertdialog');
    if (await confirm.isVisible().catch(() => false)) await confirm.getByRole('button').last().click();
  }
  if (on) teacherSelectionBefore = null;
  if (!changed) return;
  await teacher.getByRole('button', { name: 'Save features' }).click();
  // Turning features off asks first ("Turn off N features?") when Save is pressed; turning on saves straight away.
  const saved = teacher.getByText(/^Features saved/).first();
  const turnOff = teacher.getByRole('alertdialog').getByRole('button', { name: 'Turn off and save' });
  await expect(saved.or(turnOff)).toBeVisible();
  if (await turnOff.isVisible()) await turnOff.click();
  await expect(saved).toBeVisible();
}

async function teacherNavLabels(teacher: Page, key: FeatureKey) {
  await teacher.goto('/teach');
  await expect(mainNav(teacher)).toBeVisible();
  return navOf(key, 'teacher').map((n) => n.label);
}

async function studentNavLabels(student: Page, key: FeatureKey) {
  await student.goto('/learn');
  return navOf(key, 'student').map((n) => n.label);
}

for (const level of ['platform', 'institute', 'teacher'] as const) {
  test.describe(`off at the ${level} level`, () => {
    test.beforeAll(async ({ browser }) => {
      admin ??= await asUser(browser, ACCOUNTS.admin);
    });

    for (const key of FEATURE_KEYS) {
      test(`${key}: hidden everywhere when off, back when on`, async ({ browser }) => {
        const who = PEOPLE[level];
        const teacher = await page(browser, who.teacher, teachers);
        const student = await page(browser, who.student, students);
        const cls = await findClass(teacher, student, who.teacher);
        const studentSide = FEATURE_CATALOG[key].studentFacing;

        // Baseline with everything on: what the feature contributes and is visible today.
        const tNav = await teacherNavLabels(teacher, key);
        for (const label of tNav) await expect(navLink(teacher, label).first()).toBeVisible();
        const extra = EXTRA[key];
        const extraBefore = extra?.teacher ? await extra.teacher(teacher).count() : 0;
        await teacher.goto(cls.teacher);
        const tTabs = [];
        for (const label of tabsOf(key, 'teacher')) {
          if (await teacher.getByRole('tab', { name: label, exact: true }).count()) tTabs.push(label);
        }
        const sNav = await studentNavLabels(student, key);
        const sNavBefore = [];
        for (const label of sNav) if (await navLink(student, label).count()) sNavBefore.push(label);
        await student.goto(cls.student);
        const sTabs = [];
        for (const label of tabsOf(key, 'student')) {
          if (await student.getByRole('tab', { name: label, exact: true }).count()) sTabs.push(label);
        }

        // OFF.
        if (level === 'platform') await setPlatform(key, false);
        if (level === 'institute') await setInstitute(teacher, key, false);
        if (level === 'teacher') await setTeacher(teacher, key, false);
        try {
          await teacher.goto('/teach');
          for (const label of tNav) await expect(navLink(teacher, label)).toHaveCount(0);
          if (extra?.teacher) await expect(extra.teacher(teacher)).toHaveCount(0);
          // The shell home (/teach) stays: without the dashboard it is a plain start page (checked via EXTRA).
          for (const item of navOf(key, 'teacher').filter((n) => n.href !== '/teach')) {
            await teacher.goto(item.href.replace('{orgSlug}', 'brightpath-academy'));
            await expect(teacher.getByText(OFF_STATE).first()).toBeVisible();
          }
          await teacher.goto(cls.teacher);
          await expect(teacher.getByRole('heading', { level: 1 })).toBeVisible();
          for (const label of tTabs)
            await expect(teacher.getByRole('tab', { name: label, exact: true })).toHaveCount(0);

          // The student side goes with it (students only see a feature their class's teacher has on).
          await student.goto('/learn');
          if (extra?.studentHome) await expect(student.getByText(extra.studentHome).first()).toBeVisible();
          for (const label of sNavBefore) await expect(navLink(student, label)).toHaveCount(0);
          if (studentSide) {
            for (const item of navOf(key, 'student')) {
              await student.goto(item.href);
              const off = student.getByText(OFF_STATE).or(student.getByText(/Your teacher shares by email/));
              const emptyList = student.getByText(/nothing|no .* yet|not .* yet/i);
              await expect(off.or(emptyList).first()).toBeVisible();
            }
          }
          if (sTabs.length) {
            await student.goto(cls.student);
            for (const label of sTabs)
              await expect(student.getByRole('tab', { name: label, exact: true })).toHaveCount(0);
          }
        } finally {
          // ON again.
          if (level === 'platform') await setPlatform(key, true);
          if (level === 'institute') await setInstitute(teacher, key, true);
          if (level === 'teacher') await setTeacher(teacher, key, true);
        }

        // Everything is back, with its data.
        await teacher.goto('/teach');
        for (const label of tNav) await expect(navLink(teacher, label).first()).toBeVisible();
        if (extra?.teacher) await expect(extra.teacher(teacher)).toHaveCount(extraBefore);
        for (const item of navOf(key, 'teacher')) {
          await teacher.goto(item.href.replace('{orgSlug}', 'brightpath-academy'));
          await expect(teacher.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(teacher.getByText(OFF_STATE)).toHaveCount(0);
        }
        await teacher.goto(cls.teacher);
        for (const label of tTabs)
          await expect(teacher.getByRole('tab', { name: label, exact: true })).toBeVisible();
        await student.goto('/learn');
        for (const label of sNavBefore) await expect(navLink(student, label).first()).toBeVisible();
        if (sTabs.length) {
          await student.goto(cls.student);
          for (const label of sTabs)
            await expect(student.getByRole('tab', { name: label, exact: true })).toBeVisible();
        }
      });
    }
  });
}
