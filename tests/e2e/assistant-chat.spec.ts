import { expect, test, type Browser, type Page } from '@playwright/test';
import { closeSignedIn, signedIn } from './comms-helpers';

/**
 * The AI assistant end to end on the seeded app with the fake AI provider. The fake drives the conversation with the
 * offline "demo brain" (src/features/assistant/server/demo-brain.ts): it reads the request and calls the real tools,
 * so proposals, confirm cards and follow-ups run through the real runtime.
 *
 * The assistant is in beta for Elena (personal workspace) and BrightPath; Fatima never selected it. Each project uses its
 * own teacher (desktop: Elena, phone: Priya in BrightPath) so parallel projects never share a conversation, and the
 * tests in a project run in order.
 */
const ELENA = 'elena.brooks@example.com';
const PRIYA = 'priya.sharma@brightpath.example';
const FATIMA = 'fatima.shaikh@brightpath.example';

test.describe.configure({ timeout: 120_000, mode: 'serial' });
test.afterEach(closeSignedIn);

/** A signed-in teacher who has the assistant, and the tier the panel should name. */
async function teacher(browser: Browser, isMobile: boolean): Promise<{ page: Page; tier: string }> {
  if (!isMobile)
    return { page: await signedIn(browser, ELENA, { width: 1440, height: 900 }), tier: 'Standard' };
  const page = await signedIn(browser, PRIYA, { width: 390, height: 844 });
  // Priya opens in her personal workspace; the assistant beta is for BrightPath. Try her workspaces.
  await page.goto('/teach');
  const orgs = [...new Set((await page.content()).match(/org_[0-9a-z]{26}/g) ?? [])];
  for (const org of orgs) {
    await page.context().addCookies([{ name: 'debrief_ws', value: org, domain: 'localhost', path: '/' }]);
    await page.goto('/teach');
    if (await page.locator('[data-slot=assistant-launcher]').count()) break;
  }
  return { page, tier: 'Premium' };
}

function panel(page: Page) {
  return page.locator('[data-slot=assistant-panel]');
}

async function openAssistant(page: Page) {
  await page.goto('/teach');
  const launcher = page.locator('[data-slot=assistant-launcher]');
  await expect(launcher).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    if (!(await panel(page).isVisible())) await launcher.click();
    await expect(panel(page).getByRole('log', { name: 'Conversation' })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  // Wait for the saved conversation to load, then start each test from an empty chat.
  await expect(
    panel(page)
      .getByText(/I always check with you before I change anything/)
      .or(panel(page).locator('[data-role=user]').first()),
  ).toBeVisible({ timeout: 30_000 });
  const reset = panel(page).getByRole('button', { name: 'Start a new chat' });
  if (await reset.isEnabled()) {
    await reset.click();
    await expect(panel(page).getByText(/I always check with you before I change anything/)).toBeVisible();
  }
}

async function ask(page: Page, text: string) {
  const box = panel(page).getByRole('textbox', { name: 'Message the assistant' });
  await box.fill(text);
  await box.press('Enter');
  await expect(panel(page).locator('[data-role=user]').filter({ hasText: text }).last()).toBeVisible();
}

test('answers a question with a read tool and shows what it checked', async ({ browser, isMobile }) => {
  const { page, tier } = await teacher(browser, isMobile);
  await openAssistant(page);
  await expect(panel(page).getByText(`Uses ${tier} AI`)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Who is falling behind?' }).first().click();
  const answer = panel(page).locator('[data-role=assistant]').last();
  await expect(answer.getByText('Checking who is falling behind')).toBeVisible({ timeout: 30_000 });
  await expect(answer.getByText(/falling behind/i).last()).toBeVisible();
});

test('proposes an action, lets the teacher change it, and only acts on Do it', async ({
  browser,
  isMobile,
}) => {
  const { page } = await teacher(browser, isMobile);
  await openAssistant(page);
  const hour = 1 + (Date.now() % 11);
  await ask(page, `Schedule a class tomorrow at ${hour}pm`);

  const card = panel(page).getByRole('region', { name: 'Schedule a class' }).last();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText(/^Schedule “.+ class” on \d{4}-\d{2}-\d{2} at \d{2}:00/)).toBeVisible();

  // Change → edit the title → Save.
  await card.getByRole('button', { name: 'Change' }).click();
  const title = `Revision ${Date.now()}`;
  await card.getByRole('textbox', { name: /^Title/ }).fill(title);
  await card.getByRole('button', { name: 'Save changes' }).click();
  await expect(card.getByText(`Schedule “${title}”`)).toBeVisible({ timeout: 30_000 });

  await card.getByRole('button', { name: 'Do it' }).click();
  await expect(card.getByText('Done')).toBeVisible({ timeout: 30_000 });
  // The assistant follows up with a link to the new class.
  const follow = panel(page).locator('[data-role=assistant]').last().getByRole('link', { name: 'Open it' });
  await expect(follow).toBeVisible({ timeout: 30_000 });
  await follow.click();
  await page.waitForURL(/\/teach\/classes\/cls_/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 30_000 });
  // On a phone the sheet closes so the page is visible; on desktop it stays open beside the page.
  if (isMobile) await expect(panel(page)).toBeHidden();
  else await expect(panel(page)).toBeVisible();
});

test('a plan is a checklist, and Cancel changes nothing', async ({ browser, isMobile }) => {
  const { page } = await teacher(browser, isMobile);
  await openAssistant(page);
  await ask(page, 'Plan the next chapter on Mon/Wed at 6pm');
  const plan = panel(page).getByRole('region', { name: 'Plan with 3 steps' });
  await expect(plan).toBeVisible({ timeout: 30_000 });
  await expect(plan.getByText('0 of 3 done')).toBeVisible();
  await plan.getByRole('button', { name: 'Cancel the rest' }).click();
  await expect(plan.getByText(/Step 3 · Skipped/)).toBeVisible({ timeout: 30_000 });

  await ask(page, 'Post an update to my batch');
  const post = panel(page).getByRole('region', { name: 'Post in a batch chat' }).last();
  await expect(post).toBeVisible({ timeout: 30_000 });
  await post.getByRole('button', { name: 'Cancel' }).click();
  await expect(post.getByText('Cancelled · nothing changed')).toBeVisible({ timeout: 30_000 });
});

test('a teacher without the assistant gets no launcher and no endpoint', async ({ browser }) => {
  const page = await signedIn(browser, FATIMA);
  await page.goto('/teach');
  await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-slot=assistant-launcher]')).toHaveCount(0);
  const res = await page.request.post('/api/assistant/stream', { data: { message: 'hi', page: null } });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('FEATURE_DISABLED');
});
