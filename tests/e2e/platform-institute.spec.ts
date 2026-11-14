import { expect, test } from '@playwright/test';

/** An institute owner blocks a feature; the teacher's feature picker in that institute shows it locked. */
test('institute policy narrows the teacher’s feature picker', async ({ page }, info) => {
  test.setTimeout(180_000);
  const stamp = `${Date.now().toString(36)}${info.project.name}`;

  await page.goto('/sign-up');
  await page.getByLabel('Your name').fill('Owner Teacher');
  await page.getByLabel('Email').fill(`owner-${stamp}@example.com`);
  await page.getByLabel('Password').fill('Debrief!2026');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/teach\/onboarding/);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Choose your features' })).toBeVisible();
  await expect(page.locator('#feature-planner')).toBeEnabled();

  // Create an institute (owner also teaches there; it becomes the active workspace).
  await page.goto('/institute/new');
  await page.getByLabel('Institute name').fill(`Lumen ${stamp}`);
  await page.getByRole('button', { name: 'Create institute' }).click();
  await expect(page.getByRole('heading', { name: `Lumen ${stamp}` })).toBeVisible();

  // Block the class planner.
  await page.goto(`${new URL(page.url()).pathname}/features`);
  const planner = page.getByRole('switch', { name: 'Allow Class planner' });
  await expect(planner).toBeChecked();
  await planner.click();
  await expect(page.getByText('Class planner blocked for teachers here')).toBeVisible();

  // The picker (active workspace = the institute) shows it locked.
  await page.goto('/teach/onboarding?step=1');
  const card = page.locator('[data-feature="planner"]');
  await expect(card.getByText('Your institute doesn’t allow this one here.')).toBeVisible();
  await expect(page.locator('#feature-planner')).toBeDisabled();
});

test('people who don’t run an institute get a 404 for its console', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('aarav.patel@student.example');
  await page.getByLabel('Password').fill('Debrief!2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/learn/, { timeout: 30_000 });
  await page.goto('/institute/brightpath-academy');
  await expect(page.getByText('We couldn’t find that page')).toBeVisible();
});
