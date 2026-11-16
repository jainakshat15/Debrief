import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, asUser, expectNoHorizontalScroll, main, stamp } from './helpers';

/**
 * Teacher class tabs added for prototype parity: Action items (`summaries`) and Submissions (`assignments`), on the
 * seeded ready class "Graphs Deep-Dive: BFS, DFS & Dijkstra" (Priya, BrightPath).
 */

async function openReadyClass(page: Page, tab: string) {
  await page.goto('/teach/classes');
  const row = main(page)
    .getByRole('link', { name: /Graphs Deep-Dive: BFS, DFS & Dijkstra/ })
    .first();
  const href = await row.getAttribute('href');
  expect(href).toMatch(/^\/teach\/classes\/cls_/);
  await page.goto(`${href}?tab=${tab}`);
}

test('Submissions tab: counts, the class’s assignments and the student × assignment grid', async ({
  browser,
}) => {
  const page = await asUser(browser, ACCOUNTS.priya);
  await openReadyClass(page, 'submissions');
  await expect(page.getByRole('tab', { name: 'Submissions', selected: true })).toBeVisible();
  await expect(main(page).getByText('Assignments sent')).toBeVisible();
  await expect(main(page).getByText('Waiting for your grade')).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Implement Dijkstra with a heap' })).toBeVisible();
  const grid = main(page).getByRole('table');
  await expect(grid.getByRole('columnheader', { name: /Student/ })).toBeVisible();
  await expect(grid.getByRole('row', { name: /Aarav Patel/ })).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'New assignment' })).toHaveAttribute(
    'href',
    /\/teach\/assignments\/new\?classId=cls_/,
  );
  await expectNoHorizontalScroll(page);
});

test('Action items tab: add a follow-up, tick it and remove it', async ({ browser }, info) => {
  const page = await asUser(browser, ACCOUNTS.priya);
  await openReadyClass(page, 'action-items');
  const text = `Call parents about attendance ${stamp(info.project.name)}`;
  await main(page).getByPlaceholder('Add a follow-up for yourself').fill(text);
  await main(page).getByRole('button', { name: 'Add', exact: true }).first().click();
  const box = main(page).getByRole('checkbox', { name: new RegExp(text) });
  await expect(box).toBeVisible();
  await box.check();
  await expect(box).toBeChecked();
  await page.reload();
  await expect(main(page).getByRole('checkbox', { name: new RegExp(text) })).toBeChecked();
  await main(page)
    .getByRole('button', { name: `Remove “${text}”` })
    .click();
  await expect(main(page).getByText(text)).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});
