import { expect, test, type Page } from '@playwright/test';
import { clickUntil, closeSignedIn, signedIn } from './comms-helpers';
import { expectNoHorizontalScroll } from './helpers';

/** Plan 12 group C, student side (seeded demo: Aarav in DSA Batch 7, the published "Graphs Deep-Dive" class). */
const AARAV = 'aarav.patel@student.example';

async function graphsClass(page: Page): Promise<string> {
  await page.goto('/learn/classes');
  const href = await page.getByRole('link', { name: /Graphs Deep-Dive/ }).first().getAttribute('href');
  expect(href).toMatch(/^\/learn\/classes\/cls_/);
  return href as string;
}

test.describe('parity C: student class page', () => {
  test.afterEach(closeSignedIn);
  test.describe.configure({ timeout: 150_000 });

  test('the Summary tab has the due-date strip above the player and shared comment threads', async ({ browser }) => {
    const page = await signedIn(browser, AARAV);
    const href = await graphsClass(page);
    await page.goto(`${href}?tab=summary`);
    const strip = page.getByTestId('due-strip');
    await expect(strip.getByText('Due for this class')).toBeVisible();
    await expect(strip.getByText('Implement BFS and Dijkstra on the city map problem', { exact: false })).toBeVisible();
    await expect(strip.getByText(/Due /).first()).toBeVisible();

    await clickUntil(page.getByRole('radio', { name: 'Transcript' }), page.getByText(/comment on a line to ask or discuss/));
    const thread = page.getByTestId('comment-thread');
    await clickUntil(page.getByRole('button', { name: /\d+ comments on this line/ }).first(), thread.first());
    await expect(thread.first().getByText('Teacher').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('the Content tab is a split pane: pick an item and read it in place', async ({ browser }) => {
    const page = await signedIn(browser, AARAV);
    const href = await graphsClass(page);
    await page.goto(`${href}?tab=class-content`);
    const split = page.getByTestId('class-content-split');
    await expect(split).toBeVisible();
    const items = split.getByRole('list', { name: 'Shared for this class' }).getByRole('button');
    expect(await items.count()).toBeGreaterThan(1);
    const second = items.nth(1);
    const title = (await second.locator('b').innerText()).trim();
    await clickUntil(second, split.getByRole('heading', { level: 2, name: title }));
    await expect(split.getByRole('link', { name: 'Open full page' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
