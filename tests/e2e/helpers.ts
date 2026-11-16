import { expect, type Browser, type Locator, type Page } from '@playwright/test';

/** Shared helpers for the cross-role journeys, the feature matrix and the accessibility/phone sweeps. */
export const PASSWORD = 'Debrief!2026';
export const ACCOUNTS = {
  admin: 'admin@debrief.local',
  priya: 'priya.sharma@brightpath.example',
  rahul: 'rahul.mehta@brightpath.example',
  elena: 'elena.brooks@example.com',
  aarav: 'aarav.patel@student.example',
  sneha: 'sneha.iyer@student.example',
  riya: 'riya.desai@student.example',
} as const;

/** Signs `page`'s context in through the Better Auth API (cookies land in the context). */
export async function signIn(page: Page, email: string, password = PASSWORD): Promise<void> {
  const res = await page.request.post('/api/auth/sign-in/email', { data: { email, password } });
  expect(res.status(), `sign-in for ${email}`).toBe(200);
}

/** A new browser context (with the project's device settings) signed in as `email`. */
export async function asUser(browser: Browser, email: string, password = PASSWORD): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email, password);
  return page;
}

/** A unique suffix per test run and project, for names that must not collide across reruns. */
export function stamp(project: string): string {
  return `${Date.now().toString(36)}${project.slice(0, 1)}`;
}

/** Fails when the page scrolls sideways (anything wider than the viewport). */
export async function expectNoHorizontalScroll(page: Page, label = page.url()): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
}

/**
 * Clicks `target` until `then` shows. A click that lands while the page hydrates can be dropped; this retries instead
 * of sleeping.
 */
export async function clickUntil(target: Locator, then: Locator, timeout = 60_000): Promise<void> {
  await expect(async () => {
    if (await then.isVisible()) return;
    if (await target.isVisible()) await target.click();
    await expect(then).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout });
}

/** Navigates by clicking a link until the URL matches (same hydration caveat as `clickUntil`). */
export async function clickToUrl(page: Page, link: Locator, url: RegExp, timeout = 60_000): Promise<void> {
  await expect(async () => {
    if (!url.test(page.url())) await link.click();
    await expect(page).toHaveURL(url, { timeout: 8_000 });
  }).toPass({ timeout });
}

/** Picks an option of a design-system Select (Radix) by its accessible name. */
export async function pick(page: Page, label: string | RegExp, option: string | RegExp): Promise<void> {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).click();
}

/** Main landmark (pages render their content in <main>). */
export function main(page: Page): Locator {
  return page.getByRole('main');
}
