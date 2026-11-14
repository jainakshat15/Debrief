import { expect, test, type Browser, type Page } from '@playwright/test';

/** Student insights end to end: private notes stay with the teacher; the Students page and profile render. */
const PASSWORD = 'Debrief!2026';
const TEACHER = 'elena.brooks@example.com';
const STUDENT = 'riya.desai@student.example';

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
  return page;
}

test('private notes are visible to the teacher and never to the student', async ({ browser }, info) => {
  const secret = `Private e2e note ${info.project.name} ${Date.now().toString(36)}`;
  const teacher = await signedIn(browser, TEACHER);
  await teacher.goto('/teach/students');
  await expect(teacher.getByRole('heading', { level: 1, name: 'Students' })).toBeVisible();
  // A click that lands while the list hydrates can be dropped by the router; click again until we navigate.
  await expect(async () => {
    if (!/\/teach\/students\/stu_/.test(teacher.url())) {
      await teacher.getByRole('link', { name: /Riya Desai/ }).filter({ visible: true }).first().click();
    }
    await expect(teacher).toHaveURL(/\/teach\/students\/stu_/, { timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  const profileUrl = teacher.url();
  await teacher.getByPlaceholder(/Write a note about Riya/).fill(secret);
  await teacher.getByRole('button', { name: 'Save note' }).click();
  await expect(teacher.getByText(secret)).toBeVisible();

  // The student never sees it: not on their pages, and the teacher profile route isn't theirs.
  const student = await signedIn(browser, STUDENT);
  for (const path of ['/learn/assignments', '/learn/marks', profileUrl.replace(/^https?:\/\/[^/]+/, '')]) {
    await student.goto(path);
    await expect(student.locator('body')).not.toContainText(secret);
  }
});
