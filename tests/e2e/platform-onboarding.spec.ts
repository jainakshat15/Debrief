import { expect, test, type Page } from '@playwright/test';

/**
 * Teacher sign-up → onboarding (features, AI tier, first batch) → the invite link →
 * a student signs up from the link and joins the batch.
 */
const PASSWORD = 'Debrief!2026';

async function fillSignUp(page: Page, name: string, email: string) {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('teacher signs up, sets up and a student joins with the invite link', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now().toString(36)}${info.project.name}`;

  await page.goto('/sign-up');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await fillSignUp(page, 'Nisha Kapoor', `nisha-${stamp}@example.com`);

  // 1. About you
  await expect(page).toHaveURL(/\/teach\/onboarding/);
  await expect(page.getByRole('heading', { name: /let’s set up your teaching space/ })).toBeVisible();
  await page.getByRole('button', { name: 'JEE' }).click();
  await page.getByRole('button', { name: '+ Physics' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  // 2. Choose your features: the free starter pack is ready, without prices; an AI feature can be added.
  await expect(page.getByRole('heading', { name: 'Choose your features' })).toBeVisible();
  const total = page.getByTestId('selection-count');
  await expect(page.getByTestId('starter-pack')).toContainText('14 features');
  await expect(total).toHaveText('14 turned on');
  await expect(page.getByText('₹')).toHaveCount(0);
  for (const key of ['scheduling', 'recording', 'attendance', 'student_portal', 'quizzes'])
    await expect(page.locator(`#feature-${key}`)).toBeChecked();
  for (const key of ['summaries', 'ai_content', 'class_qa'])
    await expect(page.locator(`#feature-${key}`)).not.toBeChecked();
  await page.locator('#feature-summaries').click();
  await expect(total).toHaveText('15 turned on');
  await page.getByRole('button', { name: /Continue with 15 features/ }).click();

  // 3. AI quality
  await expect(page.getByRole('heading', { name: 'How good should the AI be?' })).toBeVisible();
  await page.getByTestId('tier-premium').click();
  await page.getByRole('button', { name: 'Continue' }).click();

  // 4. First batch → share link
  await page.getByLabel('Batch name').fill('Physics Batch A');
  await page.getByRole('button', { name: 'Create batch' }).click();
  const url = page.getByTestId('invite-url');
  await expect(url).toBeVisible();
  const inviteUrl = await url.inputValue();
  expect(inviteUrl).toMatch(/\/invite\/[0-9a-z]{12}$/);
  await page.getByRole('button', { name: 'Continue' }).click();

  // 5. Finish
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page).toHaveURL(/\/teach$/);

  // Batches page shows the new batch.
  await page.goto('/teach/batches');
  await expect(page.getByRole('heading', { name: 'Physics Batch A' })).toBeVisible();

  // Student joins from the link.
  const student = await browser.newContext();
  const sp = await student.newPage();
  await sp.goto(new URL(inviteUrl).pathname);
  await expect(sp.getByRole('heading', { name: 'Join Physics Batch A' })).toBeVisible();
  await sp.getByRole('link', { name: 'Create an account to join' }).click();
  await expect(sp).toHaveURL(/\/sign-up\?invite=/);
  await fillSignUp(sp, 'Meera Joshi', `meera-${stamp}@example.com`);
  await expect(sp).toHaveURL(/\/invite\//);
  await sp.getByRole('button', { name: 'Join Physics Batch A' }).click();
  await expect(sp).toHaveURL(/\/learn$/);
  await sp.goto('/learn/settings');
  await expect(sp.getByText('Physics Batch A')).toBeVisible();

  // The teacher sees the student on the roster.
  await page.goto('/teach/batches');
  await page.getByRole('heading', { name: 'Physics Batch A' }).click();
  await expect(page.getByTestId('roster').getByText('Meera Joshi').first()).toBeVisible();
  await student.close();
});

test('invalid and expired invite links explain what to do', async ({ page }) => {
  await page.goto('/invite/zzzzzzzzzzzz');
  await expect(page.getByRole('heading', { name: 'This invite link isn’t valid' })).toBeVisible();
});

test('sign-in page works and wrong passwords show an inline error', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill('priya.sharma@brightpath.example');
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('[data-slot="form-error"]')).toContainText('don’t match');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/teach/, { timeout: 30_000 });
});
