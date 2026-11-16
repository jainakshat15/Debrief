import { expect, test } from '@playwright/test';
import { ACCOUNTS, asUser, expectNoHorizontalScroll } from './helpers';

/**
 * Plan 12 group A, teacher side: the dashboard's "Class by class" charts and "Usage · last 30 days" card, and the
 * student profile's "Action items" card, on the seeded demo (Priya, BrightPath). Gating (feature off → hidden) is
 * covered by the integration tests and the feature matrix.
 */

test('dashboard shows Class by class (per batch) and Usage · last 30 days', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.priya);
  await page.goto('/teach');
  const trend = page.locator('[data-panel="dashboard.class-by-class"]');
  await expect(trend.getByRole('heading', { name: 'Class by class' })).toBeVisible({ timeout: 60_000 });
  await expect(trend.getByText('Attendance', { exact: true }).first()).toBeVisible();
  await expect(trend.getByRole('img').first()).toBeVisible();
  // Pick one batch: the charts stay.
  const picker = trend.getByRole('combobox', { name: 'Batch' });
  if (await picker.isVisible()) {
    await picker.click();
    await page.getByRole('option').nth(1).click();
    await expect(trend.getByText('Attendance', { exact: true }).first()).toBeVisible();
  }

  const usage = page.locator('[data-panel="dashboard.usage"]');
  await expect(usage.getByRole('heading', { name: 'Usage · last 30 days' })).toBeVisible();
  for (const label of ['Classes recorded', 'Minutes recorded', 'AI spend', 'Active students', 'Content made']) {
    await expect(usage.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(usage.getByText('Monthly AI budget')).toBeVisible();
  await expectNoHorizontalScroll(page, '/teach');
});

test('student profile shows the action items card', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.priya);
  await page.goto('/teach/students');
  await expect(async () => {
    if (!/\/teach\/students\/stu_/.test(page.url())) {
      await page.getByRole('link', { name: /Sneha Iyer/ }).filter({ visible: true }).first().click();
    }
    await expect(page).toHaveURL(/\/teach\/students\/stu_/, { timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  const card = page.locator('[data-card="student_insights.action-items"]');
  await expect(card.getByRole('heading', { name: 'Action items' })).toBeVisible();
  await expect(card.getByText(/\d+ of \d+ done/)).toBeVisible();
  await expect(page.getByText('Action items', { exact: true }).first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});
