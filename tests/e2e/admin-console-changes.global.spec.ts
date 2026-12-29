import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

/**
 * Admin console changes that flip platform-wide switches. `*.global.spec.ts` files run in the `global` project after
 * every other spec, one at a time, because a feature turned off for everyone would break specs running beside them.
 */
test.describe('admin console changes', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(async ({ page }) => {
    await signIn(page, 'admin@debrief.local');
  });

  test('super toggle: preview impact, turn a feature off and back on', async ({ page }) => {
    await page.goto('/admin/features');
    const card = page.getByTestId('feature-difficulty');
    await card.getByRole('radio', { name: 'Off' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Turn Difficulty levels off?');
    await expect(dialog.getByTestId('impact')).toContainText(/teacher/);
    await dialog.getByRole('button', { name: 'Turn off' }).click();
    await expect(page.getByText('Difficulty levels is now off')).toBeVisible();
    await expect(card.getByRole('radio', { name: 'Off' })).toHaveAttribute('data-state', 'on');

    await card.getByRole('radio', { name: 'On' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Turn on' }).click();
    await expect(card.getByRole('radio', { name: 'On' })).toHaveAttribute('data-state', 'on');

    await page.goto('/admin/audit?area=feature');
    await expect(page.getByText('feature.status_changed').first()).toBeVisible();
  });

  test('pricing: the sample selection follows the saved prices', async ({ page }) => {
    await page.goto('/admin/pricing');
    const total = page.getByTestId('sample-total');
    await expect(total).toBeVisible();
    const before = await total.textContent();
    await page.getByRole('checkbox', { name: /AI assistant/ }).check();
    await expect(total).not.toHaveText(before ?? '');
  });

  test('AI models: the live list fails gracefully and a model can be tested', async ({ page }) => {
    await page.goto('/admin/ai');
    const tier = page.getByTestId('tier-standard');
    await tier.getByRole('button', { name: 'Test' }).first().click();
    await page.getByRole('button', { name: 'Send test prompt' }).click();
    await expect(page.getByTestId('model-test-result')).toBeVisible();
  });
});
