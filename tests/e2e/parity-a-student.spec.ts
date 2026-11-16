import { expect, test } from '@playwright/test';
import { ACCOUNTS, asUser, expectNoHorizontalScroll } from './helpers';

/**
 * Plan 12 group A, student side, on the seeded demo (Sneha, Priya's DSA batch): class cards show "n/m done", class
 * to-dos with a due date are in "Due next" and can be ticked off, and the class page header has the
 * "n of m done in this class" meter. Gating (feature off → hidden) is covered by the integration tests.
 */

test('home: Due next lists class to-dos and class cards show n/m done', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.sneha);
  await page.goto('/learn');
  const due = page.locator('[data-widget="student_portal.due-next"]');
  await expect(due.getByRole('heading', { name: 'Due next' })).toBeVisible({ timeout: 60_000 });
  await expect(due.locator('[data-due="todo"]').first()).toBeVisible();
  await expect(page.locator('[data-block="student_portal.class-done"]').first()).toContainText(/\d+\/\d+ done/);
  await expectNoHorizontalScroll(page, '/learn');
});

test('ticking a to-do in Due next updates the class progress', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'mutates seeded data once');
  const page = await asUser(browser, ACCOUNTS.sneha);
  await page.goto('/learn');
  const row = page.locator('[data-widget="student_portal.due-next"] [data-due="todo"]').first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  const href = await row.getByRole('link').first().getAttribute('href');
  expect(href).toMatch(/\/learn\/classes\/cls_/);
  await page.goto(href!);
  const meter = page.locator('[data-block="student_portal.class-progress"]');
  await expect(meter).toContainText(/\d+ of \d+ done in this class/);
  const before = Number((await meter.innerText()).match(/(\d+) of/)?.[1]);

  const todos = page.locator('[data-block="student_portal.class-todos"]');
  const box = todos.getByRole('checkbox', { checked: false }).first();
  await box.click();
  await expect(page.getByText('Ticked off')).toBeVisible();
  await expect(meter).toContainText(`${before + 1} of`);
  // Restore the seeded state for other specs.
  await todos.getByRole('checkbox', { checked: true }).first().click();
  await expect(meter).toContainText(`${before} of`);
});

test('class page: header meter and Shared with you list the summary and to-dos', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.sneha);
  await page.goto('/learn');
  const card = page.locator('[data-widget="scheduling.upcoming-classes"] a', {
    has: page.locator('[data-block="student_portal.class-done"]'),
  });
  await expect(card.first()).toBeVisible({ timeout: 60_000 });
  const href = await card.first().getAttribute('href');
  await page.goto(`${href}?tab=details`);
  await expect(page.locator('[data-block="student_portal.class-progress"]')).toContainText(/done in this class/);
  await expect(page.locator('[data-block="student_portal.class-shared"]')).toBeVisible();
  await expectNoHorizontalScroll(page);
});
