import { expect, test, type Page } from '@playwright/test';
import { PRIYA, SNEHA, brightPathOrgId, clickUntil, closeSignedIn, signedIn } from './comms-helpers';
import { expectNoHorizontalScroll } from './helpers';

/**
 * Plan 12 group C, teacher side (seeded demo: Priya's "Graphs Deep-Dive" with a speaker timeline and transcript
 * comment threads; "Doubt session: graph traversals" waiting for review).
 */
async function teacher(browser: Parameters<typeof signedIn>[0]): Promise<Page> {
  const student = await signedIn(browser, SNEHA);
  const orgId = await brightPathOrgId(student);
  const page = await signedIn(browser, PRIYA);
  // BrightPath as the active workspace (what the workspace switcher sets).
  await page.context().addCookies([{ name: 'debrief_ws', value: orgId, domain: 'localhost', path: '/' }]);
  return page;
}

async function classHref(page: Page, title: RegExp): Promise<string> {
  await page.goto('/teach/classes');
  const href = await page.getByRole('link', { name: title }).first().getAttribute('href');
  expect(href).toMatch(/^\/teach\/classes\/cls_/);
  return href as string;
}

test.describe('parity C: recording and summary (teacher)', () => {
  test.afterEach(closeSignedIn);
  test.describe.configure({ timeout: 150_000 });

  test('"Who talked when" lanes under the player, teacher first; clicking a bar seeks', async ({ browser }) => {
    const page = await teacher(browser);
    const href = await classHref(page, /Graphs Deep-Dive/);
    await page.goto(`${href}?tab=summary`);
    const lanes = page.getByTestId('speaker-lanes');
    await clickUntil(lanes.getByText('Who talked when'), lanes.getByText('Click a bar to play from there.'));
    await expect(lanes.getByText('Teacher ·')).toBeVisible();
    await expect(lanes.getByRole('group', { name: /Aarav/ })).toBeVisible();
    const slider = page.getByRole('slider', { name: 'Seek in the recording' });
    await expect(slider).toHaveAttribute('aria-valuenow', '0');
    await lanes.getByRole('group', { name: /Aarav/ }).locator('button').first().click({ force: true });
    await expect(slider).not.toHaveAttribute('aria-valuenow', '0');
    await expectNoHorizontalScroll(page);
  });

  test('comment threads on transcript lines: open a thread, reply, see the marker', async ({ browser }, info) => {
    const page = await teacher(browser);
    const href = await classHref(page, /Graphs Deep-Dive/);
    await page.goto(`${href}?tab=summary`);
    await clickUntil(page.getByRole('radio', { name: 'Transcript' }), page.getByText(/comment on a line to start a thread/));
    const thread = page.getByTestId('comment-thread');
    await clickUntil(page.getByRole('button', { name: /\d+ comments on this line/ }).first(), thread.first());
    await expect(thread.first().getByText('This bug cost marks in last year’s mid-term.', { exact: false })).toBeVisible();
    const text = `Check the slide from ${info.project.name} ${Date.now().toString(36)}`;
    await thread.first().getByRole('textbox', { name: 'Reply' }).fill(text);
    await thread.first().getByRole('button', { name: 'Send comment' }).click();
    await expect(page.getByText('Reply posted')).toBeVisible();
    await expect(thread.first().getByText(text)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Comment at 10:10/ })).toBeVisible();
  });

  test('quick review step 1 "Who and what was this class?" shows the batch and the syllabus place', async ({ browser }) => {
    const page = await teacher(browser);
    const href = await classHref(page, /Doubt session: graph traversals/);
    await page.goto(`${href}?tab=summary`);
    const step = page.getByTestId('class-identity');
    await expect(page.getByRole('heading', { name: 'Who and what was this class?' })).toBeVisible();
    await expect(step.getByText('DSA Batch 7')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'How should we find the topics?' })).toBeVisible();
    // Toggle a topic: Save / Undo appear; Undo leaves the seeded class as it was.
    const chip = step.getByRole('button', { name: 'Topological sort' });
    await clickUntil(chip, step.getByRole('button', { name: 'Save class details' }));
    await step.getByRole('button', { name: 'Undo' }).click();
    await expect(step.getByRole('button', { name: 'Save class details' })).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
});
