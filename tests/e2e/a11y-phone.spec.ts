import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, asUser, expectNoHorizontalScroll } from './helpers';

/**
 * Accessibility (axe, WCAG 2.1 A/AA: no serious or critical violations) on the key pages of every role, in light and
 * dark, and phone width (no sideways scroll at 360 and 390 px) on every page of the app.
 * Runs on the desktop project; it sets the phone viewports itself.
 */
test.describe.configure({ timeout: 300_000 });
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop', 'Sets its own viewports; one run is enough.');
});

const TEACHER_PAGES = [
  '/teach',
  '/teach/classes',
  '{teacherClass}',
  '/teach/calendar',
  '/teach/planner',
  '/teach/syllabus',
  '/teach/library',
  '/teach/quizzes',
  '/teach/quizzes/new',
  '/teach/assignments',
  '/teach/assignments/new',
  '/teach/grading',
  '/teach/questions',
  '/teach/messages',
  '/teach/students',
  '/teach/batches',
  '/teach/notifications',
  '/teach/recordings',
  '/teach/recorder',
  '/teach/settings?section=ai',
  '/teach/settings?section=app',
  '/teach/settings',
];
const STUDENT_PAGES = [
  '/learn',
  '/learn/classes',
  '{studentClass}',
  '/learn/calendar',
  '/learn/content',
  '/learn/quizzes',
  '/learn/assignments',
  '/learn/marks',
  '/learn/attendance',
  '/learn/questions',
  '/learn/messages',
  '/learn/notifications',
  '/learn/settings',
  '/learn/join',
];
const ADMIN_PAGES = [
  '/admin',
  '/admin/features',
  '/admin/pricing',
  '/admin/usage',
  '/admin/ai',
  '/admin/users',
  '/admin/institutes',
  '/admin/jobs',
  '/admin/audit',
];
const OWNER_PAGES = [
  '/institute/brightpath-academy',
  '/institute/brightpath-academy/teachers',
  '/institute/brightpath-academy/students',
  '/institute/brightpath-academy/features',
  '/institute/brightpath-academy/settings',
];
const PUBLIC_PAGES = ['/', '/features', '/download', '/licences', '/privacy', '/sign-in', '/sign-up', '/forgot-password'];

/** Pages reached through a link (dynamic ids), resolved once per role. */
async function resolve(page: Page, path: string): Promise<string> {
  if (path === '{teacherClass}' || path === '{studentClass}') {
    const base = path === '{teacherClass}' ? '/teach/classes' : '/learn/classes';
    await page.goto(base);
    const href = await page
      .getByRole('main')
      .locator(`a[href^="${base}/cls_"]`)
      .first()
      .getAttribute('href');
    return href ?? base;
  }
  return path;
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await expect(page.locator('body')).toBeVisible();
}

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    // Toasts' live region and Next's route announcer are outside the page content.
    .exclude('[data-sonner-toaster]')
    .exclude('next-route-announcer')
    .analyze();
  const bad = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${label}: ${v.id} (${v.impact}) ${v.help} → ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    );
  return bad;
}

const ROLES = [
  { role: 'teacher', email: ACCOUNTS.priya, pages: TEACHER_PAGES },
  { role: 'student', email: ACCOUNTS.aarav, pages: STUDENT_PAGES },
  { role: 'admin', email: ACCOUNTS.admin, pages: ADMIN_PAGES },
  { role: 'institute owner', email: ACCOUNTS.priya, pages: OWNER_PAGES },
  { role: 'visitor', email: null, pages: PUBLIC_PAGES },
] as const;

for (const { role, email, pages } of ROLES) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${role}: no serious accessibility violations, ${scheme}`, async ({ browser }) => {
      const page = email ? await asUser(browser, email) : await (await browser.newContext()).newPage();
      await page.emulateMedia({ colorScheme: scheme });
      const problems: string[] = [];
      for (const raw of pages) {
        const path = await resolve(page, raw);
        await page.goto(path);
        await settle(page);
        problems.push(...(await axe(page, `${path} [${scheme}]`)));
      }
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }

  test(`${role}: every page fits a phone (360 and 390 px)`, async ({ browser }) => {
    const problems: string[] = [];
    for (const width of [360, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      if (email) {
        const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: 'Debrief!2026' } });
        expect(res.status()).toBe(200);
      }
      for (const raw of pages) {
        const path = await resolve(page, raw);
        await page.goto(path);
        await settle(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (overflow > 1) problems.push(`${path} @${width}: ${overflow}px too wide`);
      }
      await context.close();
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
}

test('dark theme: the app background and text actually switch', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.priya);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/teach');
  const [bg, fg] = await page.evaluate(() => {
    const s = getComputedStyle(document.body);
    return [s.backgroundColor, s.color];
  });
  const lum = (c: string) => {
    const [r = 0, g = 0, b = 0] = (c.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  expect(lum(bg)).toBeLessThan(80);
  expect(lum(fg)).toBeGreaterThan(150);
  await expectNoHorizontalScroll(page);
});
