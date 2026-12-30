import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * Build a quiz → share it with a batch → the student takes it (refresh mid-attempt keeps the server timer and the
 * saved answer) → results for both sides. Uses the seeded independent teacher (Elena, Grade 10-A) and her student Riya.
 */

const PASSWORD = 'Debrief!2026';

async function signIn(context: BrowserContext, email: string) {
  const res = await context.request.post('/api/auth/sign-in/email', { data: { email, password: PASSWORD } });
  expect(res.status()).toBe(200);
}

async function buildQuiz(page: Page, title: string) {
  await page.goto('/teach/quizzes/new');
  await page.getByPlaceholder('e.g. Shortest paths check-in').fill(title);
  await page.getByText('Whole quiz', { exact: true }).click();
  await page.getByRole('button', { name: 'True or false', exact: true }).first().click();
  await page.getByPlaceholder('Write the question').nth(0).fill('A claim should be arguable.');
  await page.getByRole('button', { name: 'One answer', exact: true }).first().click();
  await page.getByPlaceholder('Write the question').nth(1).fill('Which makes evidence strong?');
  const options = page.getByRole('group', { name: 'Options for question 2' }).getByPlaceholder(/^Option/);
  const words = ['It is specific and sourced', 'It is long', 'It is in bold', 'It is the last line'];
  const n = await options.count();
  for (let i = 0; i < Math.min(n, words.length); i++) await options.nth(i).fill(words[i] ?? '');
  await page
    .getByRole('group', { name: 'Options for question 2' })
    .getByLabel('Option 1 is the correct answer')
    .click();
  await page.getByRole('button', { name: 'Save quiz' }).first().click();
  await page.waitForURL(/\/teach\/quizzes\/cnt_[0-9a-z]+$/);
  return page.url().split('/').pop() ?? '';
}

test.describe('content: quizzes end to end', () => {
  test.setTimeout(180_000);

  test('teacher builds and shares a quiz, student takes it and sees results', async ({ browser }) => {
    const teacherCtx = await browser.newContext();
    await signIn(teacherCtx, 'elena.brooks@example.com');
    const teacher = await teacherCtx.newPage();
    const itemId = await buildQuiz(teacher, `Claims check ${Date.now()}`);
    expect(itemId).toMatch(/^cnt_/);

    await teacher.goto(`/teach/library/${itemId}?share=1`);
    const dialog = teacher.getByRole('dialog');
    await dialog.getByText('Grade 10-A', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Share with Grade 10-A' }).click();
    await expect(dialog).toBeHidden();

    // WhatsApp opens with the quiz's name and the students' link typed in.
    const whatsApp = teacher.getByRole('link', { name: 'Share on WhatsApp' });
    await expect(whatsApp).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=.*http/);
    const text = new URL((await whatsApp.getAttribute('href')) ?? '').searchParams.get('text') ?? '';
    expect(text).toContain('Claims check');
    expect(text).toContain(`${new URL(teacher.url()).origin}/learn/quizzes/${itemId}`);

    const studentCtx = await browser.newContext();
    await signIn(studentCtx, 'riya.desai@student.example');
    const student = await studentCtx.newPage();
    await student.goto('/learn/quizzes');
    await expect(student.getByText(/Claims check/).first()).toBeVisible();
    await student.goto(`/learn/quizzes/${itemId}`);
    await student.getByRole('button', { name: 'Start quiz' }).click();
    await student.waitForURL(/\/take\//);
    const timer = student.getByRole('timer');
    await expect(timer).toBeVisible();
    await student.getByRole('radio', { name: 'True' }).click();
    await expect(student.getByText('Saved', { exact: true })).toBeVisible();

    // Refresh: same attempt, same server deadline, answer kept.
    const before = await timer.textContent();
    await student.reload();
    await expect(student.getByRole('radio', { name: 'True' })).toHaveAttribute('aria-checked', 'true');
    const after = await student.getByRole('timer').textContent();
    expect(after).not.toBe('10:00');
    expect(before).toMatch(/\d+:\d\d/);

    await student.getByRole('button', { name: /^Question 2/ }).click();
    await student.getByRole('radio', { name: 'It is specific and sourced' }).click();
    await expect(student.getByText('Saved', { exact: true })).toBeVisible();
    await student.getByRole('button', { name: 'Submit quiz' }).last().click();
    await student.waitForURL(/\/results\//);
    await expect(student.getByText('2 of 2 correct')).toBeVisible();

    await teacher.goto(`/teach/quizzes/${itemId}`);
    await expect(teacher.getByRole('cell', { name: 'Riya Desai' })).toBeVisible();
    await teacherCtx.close();
    await studentCtx.close();
  });

  test('quiz pages need a signed-in teacher', async ({ page }) => {
    await page.goto('/teach/quizzes');
    await expect(page).toHaveURL(/sign-in/);
  });
});
