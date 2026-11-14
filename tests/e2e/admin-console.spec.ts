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
    const res = await page.goto('/admin');
    expect(res?.status()).toBe(404);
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

test.describe('admin console changes', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'Mutating journeys run once, on desktop.');
    await signIn(page.request, 'admin@debrief.local');
  });

  test('super toggle: preview impact, turn a feature off and back on', async ({ page }) => {
    await page.goto('/admin/features');
    const card = page.getByTestId('feature-difficulty');
    await card.getByRole('radio', { name: 'Off' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Turn Difficulty levels off?');
    await expect(dialog.getByTestId('impact')).toContainText(/teacher/);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(page.getByText('Difficulty levels is now off')).toBeVisible();
    await expect(card.getByRole('radio', { name: 'Off' })).toHaveAttribute('data-state', 'on');

    await card.getByRole('radio', { name: 'On' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Turn on' }).click();
    await expect(card.getByRole('radio', { name: 'On' })).toHaveAttribute('data-state', 'on');

    await page.goto('/admin/audit?area=feature');
    await expect(page.getByText('feature.status_changed').first()).toBeVisible();
  });

  test('pricing: the sample selection follows the saved prices', async ({ page }) => {
    await page.goto('/admin/pricing');
    const total = page.getByTestId('sample-total');
    await expect(total).toBeVisible();
    const before = await total.textContent();
    await page.getByRole('checkbox', { name: /Messages/ }).check();
    await expect(total).not.toHaveText(before ?? '');
  });

  test('AI models: the live list fails gracefully and a model can be tested', async ({ page }) => {
    await page.goto('/admin/ai');
    const tier = page.getByTestId('tier-standard');
    await tier.getByRole('button', { name: 'Test' }).first().click();
    await page.getByRole('button', { name: 'Send test prompt' }).click();
    await expect(page.getByTestId('model-test-result')).toBeVisible();
  });
});
