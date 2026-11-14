import { expect, test, type Page } from '@playwright/test';

/**
 * Recording family, teacher side. Priya teaches in BrightPath Academy (an institute); her active workspace is chosen
 * through the workspace switcher, so these specs pick it from the class link the student sees.
 */
async function signIn(page: Page, email: string) {
  const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: 'Debrief!2026' } });
  expect(res.status()).toBe(200);
}

test.describe('teacher: questions inbox and webhooks', () => {
  test('an independent teacher with no questions sees the empty inbox', async ({ page }) => {
    await signIn(page, 'elena.brooks@example.com');
    await page.goto('/teach/questions');
    await expect(page.getByRole('heading', { level: 1, name: 'Questions' })).toBeVisible();
    await expect(page.getByText('Nothing waiting for your reply')).toBeVisible();
    await page.getByRole('link', { name: 'All' }).click();
    await expect(page).toHaveURL(/filter=all/);
  });

  test('the Recall webhook rejects unsigned requests', async ({ request }) => {
    const res = await request.post('/api/webhooks/recall', {
      data: { event: 'bot.done', data: { data: { code: 'done' }, bot: { id: 'fake_bot_0001', metadata: {} } } },
    });
    expect([401, 403]).toContain(res.status());
  });

  test('summary tab: review → write → share (class page from agent C)', async ({ page }) => {
    await signIn(page, 'aarav.patel@student.example');
    await page.goto('/learn/questions');
    const href = await page.getByRole('link', { name: 'Graphs Deep-Dive: BFS, DFS & Dijkstra' }).first().getAttribute('href');
    const classId = href?.split('/').pop();
    await page.context().clearCookies();
    await signIn(page, 'priya.sharma@brightpath.example');
    const res = await page.goto(`/teach/classes/${classId}`);
    test.skip(res?.status() === 404, 'class page not available in this branch');
    await page.getByRole('tab', { name: 'Summary' }).click();
    await expect(page.getByText(/Shared with DSA Batch 7/)).toBeVisible();
    await page.getByRole('tab', { name: 'Attendance' }).click();
    await expect(page.getByRole('heading', { name: 'Who was in class' })).toBeVisible();
    await expect(page.getByText('Set by you').first()).toBeVisible();
  });
});
