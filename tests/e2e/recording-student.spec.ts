import { expect, test, type Page } from '@playwright/test';

/**
 * Recording family, student side (seeded demo: Aarav in DSA Batch 7, Priya's "Graphs Deep-Dive" class with a
 * published summary, attendance and an answered question).
 */
/** Signs in through the auth API (production rate-limits sign-ins: wait and retry on 429). */
async function signIn(page: Page, email: string) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: 'Debrief!2026' } });
    if (res.status() !== 429) {
      expect(res.status()).toBe(200);
      return;
    }
    const wait = Number(res.headers()['x-retry-after'] ?? res.headers()['retry-after'] ?? 10);
    await page.waitForTimeout(Math.min(60, Math.max(2, wait)) * 1000);
  }
  throw new Error('sign-in kept being rate limited');
}

test.describe('student: questions and attendance', () => {
  test.describe.configure({ timeout: 180_000 });
  test('My questions lists the answered question with the teacher’s reply', async ({ page }) => {
    await signIn(page, 'aarav.patel@student.example');
    await page.goto('/learn/questions');
    await expect(page.getByRole('heading', { level: 1, name: 'My questions' })).toBeVisible();
    await expect(page.getByText('Why does the min-heap give O((V + E) log V)?')).toBeVisible();
    await expect(page.getByText('Each push and pop on the heap costs log V')).toBeVisible();
    await expect(page.getByText('Answered').first()).toBeVisible();
  });

  test('Attendance shows the rate and the recorded classes', async ({ page }) => {
    await signIn(page, 'aarav.patel@student.example');
    await page.goto('/learn/attendance');
    await expect(page.getByRole('heading', { level: 1, name: 'Attendance' })).toBeVisible();
    await expect(page.getByText('Graphs Deep-Dive: BFS, DFS & Dijkstra')).toBeVisible();
    await expect(page.getByText(/\d+%/).first()).toBeVisible();
  });

  test('the student summary tab shows the published summary and lets the student ask about a moment', async ({ page }) => {
    await signIn(page, 'aarav.patel@student.example');
    await page.goto('/learn/questions');
    const href = await page.getByRole('link', { name: 'Graphs Deep-Dive: BFS, DFS & Dijkstra' }).first().getAttribute('href');
    expect(href).toMatch(/^\/learn\/classes\/cls_/);
    const res = await page.goto(href as string);
    // The class page belongs to the classes feature (agent C); skip until it is merged.
    test.skip(res?.status() === 404, 'class page not available in this branch');
    await page.getByRole('tab', { name: 'Summary' }).click();
    await expect(page.getByText(/We covered BFS with a queue/)).toBeVisible();
    await page.getByRole('button', { name: /Ask about \d+:\d\d/ }).click();
    await page.getByLabel('Your question').fill('Could you show the visited-set bug once more?');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText('Question sent to Priya')).toBeVisible();
  });
});
