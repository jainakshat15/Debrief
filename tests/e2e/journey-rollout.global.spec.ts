import { expect, test, type Locator, type Page } from '@playwright/test';
import { ACCOUNTS, PASSWORD, asUser } from './helpers';

/**
 * Admin rolls a feature out and prices it, and teachers see each step: off → hidden from the picker and the nav;
 * beta → only the allow-listed teacher may pick it; on → everyone, at the new price, with the live monthly total.
 * Global: it flips the platform switch for everyone, so it runs alone after the parallel projects.
 */
test.describe.configure({ mode: 'serial', timeout: 240_000 });

// The nav label is "Planner" (the prototype says "Plan classes"); accept either.
const FEATURE = { key: 'planner', name: 'Class planner', nav: /^(Planner|Plan classes)/ };
const stamp = Date.now().toString(36);
const newTeacher = { name: `Rollout Teacher ${stamp}`, email: `rollout-${stamp}@example.com` };

async function setStatus(admin: Page, status: 'Off' | 'Beta' | 'On') {
  await admin.goto('/admin/features');
  const group = admin.getByRole('radiogroup', { name: `Status of ${FEATURE.name}` });
  if ((await group.getByRole('radio', { name: status }).getAttribute('data-state')) === 'on') return;
  await group.getByRole('radio', { name: status }).click();
  const confirm = admin.getByRole('alertdialog');
  await expect(confirm).toContainText(`Turn ${FEATURE.name} ${status.toLowerCase()}?`);
  await confirm.getByRole('button', { name: `Turn ${status.toLowerCase()}` }).click();
  await expect(admin.getByText(`${FEATURE.name} is now ${status.toLowerCase()}`).first()).toBeVisible();
}

/** The new teacher's feature picker (onboarding step "Choose your features"). */
async function picker(page: Page): Promise<Locator> {
  await page.goto('/teach/onboarding?step=1');
  await expect(page.getByRole('heading', { name: 'Choose your features' })).toBeVisible();
  return page.locator(`#feature-${FEATURE.key}`);
}

test('admin turns a feature off, into beta for one teacher, then on with a new price', async ({
  browser,
}) => {
  // A brand-new teacher, mid-onboarding.
  const teacher = await (await browser.newContext()).newPage();
  await teacher.goto('/sign-up');
  await teacher.getByLabel('Your name').fill(newTeacher.name);
  await teacher.getByLabel('Email').fill(newTeacher.email);
  await teacher.getByLabel('Password').fill(PASSWORD);
  await teacher.getByRole('button', { name: 'Create account' }).click();
  await expect(teacher).toHaveURL(/\/teach\/onboarding/);
  await teacher.getByRole('button', { name: 'Continue' }).click(); // "About you" → "Choose your features"
  await expect(teacher.getByRole('heading', { name: 'Choose your features' })).toBeVisible();
  await expect(await picker(teacher)).toBeEnabled();

  const admin = await asUser(browser, ACCOUNTS.admin);
  const elena = await asUser(browser, ACCOUNTS.elena);
  const nav = elena.getByRole('navigation').getByRole('link', { name: FEATURE.nav });

  try {
    // OFF: gone from the picker and from Elena's nav (she had picked it).
    await elena.goto('/teach');
    await expect(nav.first()).toBeVisible();
    await setStatus(admin, 'Off');
    // Off leaves no trace: the picker doesn't offer it at all.
    await expect(await picker(teacher)).toHaveCount(0);
    await elena.goto('/teach');
    await expect(nav).toHaveCount(0);
    await elena.goto('/teach/planner');
    await expect(elena.getByText(/isn.t turned on|not turned on|turned off/i).first()).toBeVisible();

    // BETA for the new teacher only.
    await setStatus(admin, 'Beta');
    await admin.getByTestId(`feature-${FEATURE.key}`).getByRole('button', { name: 'Beta access' }).click();
    const sheet = admin.getByRole('dialog', { name: `Beta access to ${FEATURE.name}` });
    await sheet.getByRole('combobox').first().click();
    await admin.getByPlaceholder('Search teachers').fill(newTeacher.email);
    await admin.getByRole('option', { name: new RegExp(newTeacher.name) }).click();
    await admin.keyboard.press('Escape');
    await sheet.getByRole('button', { name: 'Preview impact' }).click();
    await expect(sheet.getByTestId('beta-impact')).toBeVisible();
    await sheet.getByRole('button', { name: 'Save beta list' }).click();
    await expect(admin.getByText(`Beta list for ${FEATURE.name} saved`)).toBeVisible();
    await expect(await picker(teacher)).toBeEnabled();
    await elena.goto('/teach');
    await expect(nav).toHaveCount(0);

    // ON for everyone, at a new price (admin only for now); the picker counts it straight away.
    await setStatus(admin, 'On');
    const card = admin.getByTestId(`feature-${FEATURE.key}`);
    await card.getByRole('button', { name: `Edit price of ${FEATURE.name}` }).click();
    const priceDialog = admin.getByRole('dialog', { name: `Price of ${FEATURE.name}` });
    await priceDialog.getByRole('spinbutton').fill('777');
    await priceDialog.getByRole('button', { name: 'Save price' }).click();
    await expect(admin.getByText(`${FEATURE.name} price saved`)).toBeVisible();
    await expect(card.getByText('₹777/mo')).toBeVisible();

    const box = await picker(teacher);
    await expect(box).toBeEnabled();
    const featureCard = teacher.locator(`[data-feature="${FEATURE.key}"]`);
    await expect(featureCard.getByText('₹')).toHaveCount(0); // teachers see no prices for now (SHOW_PRICES)
    const total = teacher.getByTestId('selection-count');
    const before = await total.textContent();
    await box.click(); // picks it (and its dependencies): the count moves live
    await expect(total).not.toHaveText(before ?? '');
    await box.click();
    await expect(total).not.toHaveText(/^$/);

    await elena.goto('/teach');
    await expect(nav.first()).toBeVisible();
  } finally {
    // Leave the platform as seeded for any spec that runs later.
    await setStatus(admin, 'On');
    const card = admin.getByTestId(`feature-${FEATURE.key}`);
    await card.getByRole('button', { name: `Edit price of ${FEATURE.name}` }).click();
    const priceDialog = admin.getByRole('dialog', { name: `Price of ${FEATURE.name}` });
    const defaultPrice = /Default: ₹([\d,]+)/
      .exec((await priceDialog.textContent()) ?? '')?.[1]
      ?.replace(/,/g, '');
    if (defaultPrice) {
      await priceDialog.getByRole('spinbutton').fill(defaultPrice);
      await priceDialog.getByRole('button', { name: 'Save price' }).click();
      await expect(admin.getByText(`${FEATURE.name} price saved`)).toBeVisible();
    }
  }
});
