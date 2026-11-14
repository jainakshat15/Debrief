import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Admin console journeys against the seeded demo (admin@debrief.local). Mutating tests run once (desktop project)
 * and restore what they change, so the phone project and other specs see the seeded state.
 */
const PASSWORD = 'Debrief!2026';

async function signIn(request: APIRequestContext, email: string) {
  const res = await request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe('admin console access', () => {
  test('signed-out visitors are sent to sign in', async ({ page }) => {
    await page.goto('/admin/features');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin/);
  });

  test('teachers get a plain 404 (the console is not revealed)', async ({ page }) => {
    await signIn(page.request, 'priya.sharma@brightpath.example');
    await page.goto('/admin');
    // With Cache Components the static shell streams before the admin check runs, so Next keeps the 200 status and
    // renders the not-found page (marked noindex). What matters: nothing of the console is revealed.
    await expect(page.getByRole('heading', { name: 'We couldn’t find that page' })).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    await expect(page.getByRole('link', { name: /Features|Pricing|Usage/ })).toHaveCount(0);
    const csv = await page.request.get('/admin/usage/export');
    expect(csv.status()).toBe(404);
  });
});

test.describe('admin console', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page.request, 'admin@debrief.local');
  });

  test('overview shows KPIs with explanations, trends and alerts', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    for (const label of [
      'Active teachers',
      'Active students',
      'Classes recorded',
      'AI spend',
      'Projected monthly revenue',
    ]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /about|more information/i }).first()).toBeVisible();
    await expect(page.getByText('Needs attention')).toBeVisible();
    await expect(page.getByText(/gave up/)).toBeVisible();
    await noHorizontalScroll(page);
  });

  test('usage dashboard drills into a teacher and exports CSV', async ({ page }) => {
    await page.goto('/admin/usage');
    await expect(page.getByRole('heading', { level: 1, name: 'Usage' })).toBeVisible();
    await noHorizontalScroll(page);
    const teacher = page.getByRole('link', { name: 'Priya Sharma' }).first();
    // Keep the link clear of the phone tab bar before clicking.
    await teacher.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await teacher.click();
    await page.waitForURL(/\/admin\/usage\/usr_/);
    await expect(page.getByRole('heading', { level: 1, name: 'Priya Sharma' })).toBeVisible();
    await expect(page.getByText('Aarav Patel').first()).toBeVisible();
    await expect(page.getByText('Feature use over time', { exact: true })).toBeVisible();
    await noHorizontalScroll(page);

    const res = await page.request.get('/admin/usage/export?range=90d');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    const body = await res.text();
    expect(body).toContain('teacher_id,name,email,students,active_students');
    expect(body).toContain('priya.sharma@brightpath.example');
  });

  test('every admin page renders without horizontal scroll', async ({ page }) => {
    for (const [path, title] of [
      ['/admin/features', 'Features'],
      ['/admin/pricing', 'Pricing'],
      ['/admin/ai', 'AI models'],
      ['/admin/institutes', 'Institutes'],
      ['/admin/users', 'Users'],
      ['/admin/jobs', 'Jobs and webhooks'],
      ['/admin/audit', 'Audit log'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await noHorizontalScroll(page);
    }
  });
});
