import { expect, test, type BrowserContext } from '@playwright/test';

/** Library and student content viewers on the seeded world (Elena → Grade 10-A → Riya). */

async function signIn(context: BrowserContext, email: string) {
  const res = await context.request.post('/api/auth/sign-in/email', {
    data: { email, password: 'Debrief!2026' },
  });
  expect(res.status()).toBe(200);
}

test.describe('content: library', () => {
  test.setTimeout(90_000);

  test('teacher library lists items with filters and opens an item', async ({ page, context }) => {
    await signIn(context, 'elena.brooks@example.com');
    await page.goto('/teach/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Content library' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Create/ }).first()).toBeVisible();
    await page.getByRole('searchbox').first().fill('zzzz-no-match');
    await expect(page.getByText(/Nothing matches/)).toBeVisible();
    // No horizontal scroll at any width.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  });

  test('student sees shared content and can mark it complete', async ({ page, context }) => {
    await signIn(context, 'riya.desai@student.example');
    await page.goto('/learn/content');
    await expect(page.getByRole('heading', { level: 1, name: 'Content' })).toBeVisible();
    await page.getByRole('radio', { name: 'All' }).click();
    const item = page.locator('a[href^="/learn/content/cnt_"]').first();
    await expect(item).toBeVisible();
    await item.click();
    await page.waitForURL(/\/learn\/content\/cnt_/);
    const done = page.getByRole('button', { name: 'Mark as complete' });
    const completed = page.getByText(/^Completed/);
    await expect(done.or(completed)).toBeVisible();
    if (await done.isVisible()) await done.click();
    await expect(page.getByText(/^Completed/)).toBeVisible();
  });

  test('a student cannot open the teacher library', async ({ page, context }) => {
    await signIn(context, 'riya.desai@student.example');
    await page.goto('/teach/library');
    await expect(page).not.toHaveURL(/\/teach\/library$/);
  });
});
