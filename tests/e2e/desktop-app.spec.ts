import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, asUser, expectNoHorizontalScroll } from './helpers';

/** The website's side of the desktop app. The app itself is played by a stand-in; tests/desktop drives the real one. */
interface ModelFile {
  id: string;
  name: string;
  files: { size: number }[];
}
const MODELS = JSON.parse(readFileSync('desktop/models.json', 'utf8')) as ModelFile[];

function fakeApp({ models, site }: { models: ModelFile[]; site: string }) {
  const state = {
    version: '1.0.0',
    os: 'windows',
    hardware: { cpu: 'Intel Core i3', cores: 4, ramGb: 7.8 },
    freeDiskBytes: 42e9,
    models: models.map((m, i) => ({
      ...m,
      sizeBytes: m.files.reduce((n, f) => n + f.size, 0),
      fit: i === 1 ? 'slow' : 'good',
      suggested: i === 0,
      inUse: i === 0,
      status: i === 0 ? 'ready' : 'none',
      message: null as string | null,
      doneBytes: 0,
    })),
    jobs: [
      {
        id: 'rec_1',
        classId: 'cls_1',
        title: 'Algebra',
        userId: 'u',
        phase: 'transcribing',
        paused: false,
        progress: 0.4,
        message: null,
        finishedAt: null,
      },
      {
        id: 'rec_2',
        classId: 'cls_2',
        title: 'Optics',
        userId: 'u',
        phase: 'failed',
        paused: false,
        progress: 0,
        message: 'The disk is full.',
        finishedAt: 1,
      },
    ],
    settings: { autoTranscribe: true, language: 'auto', autoUpdate: true },
    signedIn: true,
    online: true,
    update: { stage: 'ready', version: '1.1.0', doneBytes: 1, totalBytes: 1, message: null, checkedAt: 1 },
  };
  const calls: [string, unknown][] = [];
  Object.assign(window, {
    calls,
    debriefApp: { version: '1.0.0', os: 'windows', site },
    __TAURI_INTERNALS__: {
      invoke: async (
        command: string,
        args: { id?: string; action?: string; settings?: typeof state.settings },
      ) => {
        if (command === 'app_state') return structuredClone(state);
        calls.push([command, args]);
        const job = state.jobs.find((j) => j.id === args.id);
        if (command === 'job_action' && job && args.action === 'pause') job.paused = true;
        if (command === 'job_action' && job && args.action === 'remove')
          throw 'That recording isn’t on the list any more.';
        const model = state.models.find((m) => m.id === args.id);
        if (command === 'model_action' && model && args.action === 'download')
          Object.assign(model, { status: 'downloading', doneBytes: 50e6 });
        if (command === 'set_settings' && args.settings) state.settings = args.settings;
        return null;
      },
    },
  });
}
const inApp = (page: Page) => page.addInitScript(fakeApp, { models: MODELS, site: 'http://localhost' });
const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { calls: [string, unknown][] }).calls);

test('download page recognises the computer', async ({ browser, baseURL }) => {
  const UA = {
    windows:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    phone:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  };
  for (const [name, userAgent] of Object.entries(UA)) {
    const context = await browser.newContext({ userAgent, ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    await page.goto('/download');
    await expect(page.getByRole('heading', { name: 'Debrief on your computer' })).toBeVisible();
    if (name === 'windows') {
      await expect(page.getByText('Opening it the first time on Windows')).toBeVisible();
      await expect(page.getByText('Opening it the first time on a Mac')).toHaveCount(0);
    } else await expect(page.getByText('Open this page on your computer to get it.')).toBeVisible();
    await context.close();
  }
});

test('teacher runs the app page inside the app', async ({ browser }) => {
  const page = await asUser(browser, ACCOUNTS.elena);
  await inApp(page);
  await page.goto('/teach/app');
  await expect(page.getByTestId('app-updates')).toContainText('Version 1.1.0 is ready');
  await expect(page.getByTestId('model-core')).toContainText('Runs well on this computer');
  await expect(page.locator('main')).not.toContainText(/nemotron|parakeet|whisper|nvidia/i);

  const algebra = page.getByTestId('app-job').filter({ hasText: 'Algebra' });
  await algebra.getByRole('button', { name: 'Pause' }).click();
  await expect(algebra.getByText('Paused at 40%')).toBeVisible();
  await page.getByRole('button', { name: 'Take Optics off the list' }).click();
  await expect(page.getByText('That recording isn’t on the list any more.')).toBeVisible();

  await page.getByTestId('model-lite').getByRole('button', { name: 'Download' }).click();
  await expect(page.getByTestId('model-lite')).toContainText('50 MB of 161 MB');
  await page.getByRole('switch', { name: /Update the app by itself/ }).click();
  await expect(page.getByRole('switch', { name: /Update the app by itself/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Restart and update' }).click();
  expect((await calls(page)).at(-1)).toEqual(['update_action', { action: 'install' }]);

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // Colours fade when the scheme changes: measure them once they are there.
    await page.waitForTimeout(50);
    await page.waitForFunction(() => document.getAnimations().every((x) => !(x instanceof CSSTransition)));
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => [v.id, v.nodes.map((n) => n.html)]),
    ).toEqual([]);
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoHorizontalScroll(page);
});

test('in a browser the app page offers the download, and app sign-in needs a full link', async ({
  browser,
}) => {
  const page = await asUser(browser, ACCOUNTS.elena);
  await page.goto('/teach/app');
  await expect(page.locator('main').getByRole('link', { name: /Download Debrief/ })).toHaveAttribute(
    'href',
    '/download',
  );
  await page.goto('/app-sign-in?c=short');
  await expect(page.getByText('This link isn’t complete.')).toBeVisible();
  await page.goto(`/app-sign-in?c=${'aB3'.repeat(14)}x`);
  await expect(page.getByText('AB3-AB3')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Go back to the Debrief app.')).toBeVisible();
});
