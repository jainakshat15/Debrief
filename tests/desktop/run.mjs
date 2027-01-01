/* eslint-disable no-console -- a command line script */
/**
 * Drives the real desktop app (Windows) against a local copy of the website: sign in through the browser, turn a
 * recording into text, pause, get killed in the middle, go on after a restart, and survive losing the connection.
 *
 *   npm run build
 *   (close the installed app first, or set TAURI_CONFIG='{"identifier":"com.yourwingmanai.debrief.test"}' for this build)
 *   cd desktop && cargo build --profile quick --features dev-site && cd ..
 *   [ONLY_LOOK=1] node tests/desktop/run.mjs <folder with the "swift" model files> <recording.webm> [<folder for screenshots>]
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startFakeOllama } from '../support/fake-ollama.mjs';
import { startFakeGoogle } from '../support/fake-google.mjs';
import { compareLook } from './look.mjs';

const [modelDir, recording, shotDir] = process.argv.slice(2);
const work = mkdtempSync(path.join(tmpdir(), 'debrief-desktop-'));
const shots = path.resolve(shotDir ?? path.join(work, 'shots'));
mkdirSync(shots, { recursive: true });
const freePort = () =>
  new Promise((ok) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
const [port, debugPort] = [await freePort(), await freePort()];
const APP = `http://localhost:${port}`;
const t0 = performance.now();
const step = (text) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${text}`);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(what, fn, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await sleep(250);
  }
}

const google = await startFakeGoogle();
const ollama = await startFakeOllama();
const env = {
  ...process.env,
  NODE_ENV: 'production',
  PORT: String(port),
  APP_URL: APP,
  NEXT_PUBLIC_APP_URL: APP,
  BETTER_AUTH_URL: APP,
  DATA_DIR: work,
  DATABASE_URL: `pglite://${path.join(work, 'pglite')}`,
  BETTER_AUTH_SECRET: 'e2e-only-secret-not-for-production-use-0123456789',
  CRON_SECRET: 'e2e-cron-secret-0123456789',
  AI_PROVIDER: 'fake',
  RECALL_PROVIDER: '',
  RECALL_API_KEY: '',
  STORAGE_PROVIDER: '',
  EMAIL_PROVIDER: 'console',
  AUTH_REQUIRE_EMAIL_VERIFICATION: 'false',
  AUTH_RATE_LIMIT: 'false',
  LOG_LEVEL: 'warn',
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_OAUTH_BASE_URL: google.url,
  GOOGLE_API_BASE_URL: google.url,
};
let server;
let app;
let browser;
const healthy = () =>
  fetch(`${APP}/api/health`).then(
    (r) => r.ok,
    () => false,
  );
const startSite = async () => {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], {
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await until('the website', healthy, 60_000);
};
const ended = (p) => new Promise((ok) => (p.exitCode !== null || p.signalCode ? ok() : p.once('exit', ok)));
const stop = async (p) => {
  p.kill('SIGKILL');
  await ended(p);
};

// ------------------------------------------------------------------------------------------ a recording waiting in Drive
const teacher = { email: 'elena.brooks@example.com', password: 'Debrief!2026' };
let cookie = '';
const call = async (url, body, headers = {}) => {
  const res = await fetch(`${APP}${url}`, {
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    headers: { cookie, origin: APP, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return res;
};
async function recordingInDrive() {
  const login = await call('/api/auth/sign-in/email', teacher);
  cookie = login.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const out = await call('/api/drive/connect?mode=connect');
  const back = await fetch(out.headers.get('location'), { redirect: 'manual' });
  await fetch(back.headers.get('location'), { redirect: 'manual', headers: { cookie } });
  const video = readFileSync(recording);
  const about = {
    clientId: crypto.randomUUID(),
    classId: null,
    title: 'Quadratic equations',
    startedAt: new Date(Date.now() - 600_000).toISOString(),
  };
  const { data } = await (
    await call('/api/extension/uploads', { ...about, mimeType: 'video/webm', sizeBytes: video.length })
  ).json();
  const put = await fetch(data.uploadUrl, {
    method: 'PUT',
    headers: { 'content-range': `bytes 0-${video.length - 1}/${video.length}` },
    body: video,
  });
  const file = await put.json();
  const turns = [];
  for (let t = 0; t < 600; t += 26.76)
    turns.push(
      { speaker: 0, startMs: t * 1000, endMs: (t + 17) * 1000 },
      { speaker: 1, startMs: (t + 18) * 1000, endMs: (t + 24.5) * 1000 },
    );
  const done = await call('/api/extension/recordings', {
    ...about,
    driveFileId: file.id,
    durationMs: 120_000,
    participants: [
      { name: 'Elena Brooks', isSelf: true, joinedMs: 0, leftMs: 120_000 },
      { name: 'Aarav Patel', joinedMs: 0, leftMs: 120_000 },
    ],
    turns,
  });
  assert.equal(done.status, 200);
  return (await done.json()).data.classId;
}

// ------------------------------------------------------------------------------------------------------------------- app
const data = path.join(work, 'app');
const swift = JSON.parse(readFileSync('desktop/models.json', 'utf8')).find((m) => m.id === 'swift');
const model = path.join(data, 'models', 'swift');
mkdirSync(model, { recursive: true });
for (const f of swift.files) linkSync(path.join(modelDir, f.name), path.join(model, f.name));

async function openApp() {
  app = spawn('desktop/target/quick/debrief.exe', [], {
    env: {
      ...process.env,
      DEBRIEF_SITE: APP,
      DEBRIEF_DATA: data,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
    },
    stdio: 'ignore',
  });
  browser = await until('the app window', () =>
    chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`).catch(() => null),
  );
  return until('its page', () => browser.contexts()[0]?.pages()[0]);
}
const state = (page) => page.evaluate(() => window.__TAURI_INTERNALS__.invoke('app_state'));
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const pieces = () => {
  const jobs = path.join(data, 'jobs');
  for (const j of existsSync(jobs) ? readdirSync(jobs) : [])
    for (const f of readdirSync(path.join(jobs, j)))
      if (f.endsWith('.jsonl')) return readFileSync(path.join(jobs, j, f), 'utf8').split('\n').length - 1;
  return 0;
};

try {
  execFileSync('npm run db:seed', { env, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
  step('database ready');

  // Without a connection the app says so, and moves on by itself once the website answers.
  let page = await openApp();
  await page.getByText('Can’t reach Debrief').waitFor();
  await shot(page, '1-offline');
  step('says that there is no connection');
  await startSite();
  const classId = await recordingInDrive();
  await page.waitForURL(/sign-in/, { timeout: 60_000 });
  step('website is back: sign-in page opened by itself');

  // "Continue with Google" finishes in the browser.
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.getByText('Finish in your browser').waitFor();
  const opened = await until(
    'the browser page',
    () => existsSync(path.join(data, 'opened.txt')) && readFileSync(path.join(data, 'opened.txt'), 'utf8'),
  );
  await shot(page, '2-sign-in');
  const challenge = new URL(opened).searchParams.get('c');
  const html = await (await call(`/app-sign-in?c=${challenge}`)).text();
  const code = await page.locator('p.font-mono').textContent();
  assert.ok(html.includes(code), 'both show the same code');
  assert.equal((await call('/api/auth/desktop/approve', { challenge })).status, 200);
  await page.waitForURL((u) => u.pathname === '/teach', { timeout: 30_000 });
  step(`signed in with code ${code}`);
  await shot(page, '3-dashboard');

  if (ollama) {
    // AI on this computer: choose a model, ask the assistant, turn it off again.
    await page.goto(`${APP}/teach/settings?section=ai`);
    await page.getByText(/We suggest Debrief AI/).waitFor();
    await page.screenshot({ path: path.join(shots, '3-ai.png'), fullPage: true });
    await page.getByRole('button', { name: 'Use test-model:latest' }).click({ timeout: 30_000 });
    await page.getByText('AI is on').waitFor({ timeout: 60_000 });
    await shot(page, '3-ai-on');
    const started = performance.now();
    const reply = await page.evaluate(async () => {
      const res = await fetch('/api/assistant/stream', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Hello' }),
      });
      return res.text();
    });
    assert.match(reply, /laptop/);
    assert.match(reply, /नमस्ते/);
    assert.doesNotMatch(reply, /"error"/);
    const chat = ollama.asked.at(-1);
    assert.equal(chat.model, 'test-model:latest');
    assert.ok(chat.tools.length > 10 && chat.options.num_ctx === 16384);
    step(`the assistant answered from this computer in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    await page.getByRole('button', { name: 'Turn off' }).click();
    await page.getByText('AI is included for you').waitFor();
    assert.equal((await state(page)).ai.chosen, null);
    step('AI turned off');
  } else step('SKIPPED the AI check: something else uses port 11434');

  if (!process.env.ONLY_LOOK) {
    await page.goto(`${APP}/teach/recordings`);
    await page.getByTestId('recordings').waitFor();
    const first = await state(page);
    assert.equal(first.models.find((m) => m.inUse && m.id === 'swift').status, 'ready');
    await page.locator('[data-testid="app-job"][data-phase="transcribing"]').waitFor({ timeout: 60_000 });
    await page.screenshot({ path: path.join(shots, '4-app-page.png'), fullPage: true });
    step('the recording was found and started by itself');

    // Pause: the worker goes away and nothing more is written.
    await until('the first text', () => pieces() >= 1, 120_000);
    await page.getByTestId('app-job').getByRole('button', { name: 'Pause' }).click();
    await page
      .getByTestId('app-job')
      .getByText(/^Paused/)
      .waitFor();
    await sleep(1500);
    const atPause = pieces();
    await sleep(4000);
    assert.equal(pieces(), atPause, 'nothing happens while paused');
    step(`paused after ${atPause} piece(s)`);
    await page.getByTestId('app-job').getByRole('button', { name: 'Go on' }).click();
    await until('more text', () => pieces() > atPause, 120_000);
    step('went on');

    // Killed, like a crash or a flat battery.
    const atKill = pieces();
    await stop(app);
    await sleep(1500);
    // Only the one under test: the real app may be open too.
    const ours = "Get-CimInstance Win32_Process -Filter \"Name='debrief.exe'\" | Where-Object ExecutablePath -like '*\\target\\quick\\*'";
    const left = execFileSync('powershell', ['-NoProfile', '-Command', `@(${ours}).Count`]).toString().trim();
    assert.equal(left, '0', 'the worker ends with the app');
    assert.ok(pieces() >= atKill);
    page = await openApp();
    await page.waitForURL((u) => u.pathname === '/teach', { timeout: 30_000 });
    const resumed = await until('the job', async () => (await state(page)).jobs[0]);
    assert.notEqual(resumed.phase, 'done');
    step(`killed at ${atKill} piece(s), opened again: still signed in, the job is still there`);

    // The website goes away while the work is running: it finishes, waits, and sends the text later.
    await until('work again', async () => (await state(page)).jobs[0].phase === 'transcribing', 60_000);
    await stop(server);
    step('website stopped');
    await until(
      'the end of the work',
      async () => /internet/.test((await state(page)).jobs[0].message ?? ''),
      400_000,
    );
    step('finished offline, waiting to send');
    await startSite();
    await until('sent', async () => (await state(page)).jobs[0].phase === 'done', 90_000);
    step('sent by itself');
    assert.deepEqual(readdirSync(path.join(data, 'jobs')), [], 'the video is gone from this computer');

    await page.goto(`${APP}/teach/classes/${classId}?tab=recording`);
    await page.getByText('Transcript', { exact: true }).first().waitFor();
    const text = await page.locator('main').innerText();
    assert.match(text, /quadratic equations/i);
    assert.match(text, /linear equation/i);
    assert.match(text, /Aarav Patel/);
    await shot(page, '5-transcript');
    step('the transcript is on the class page, with speakers');

    await page.goto(`${APP}/teach/recorder`);
    await page.getByRole('heading', { name: 'Recorder settings' }).waitFor();
    await page.screenshot({ path: path.join(shots, '6-recorder.png'), fullPage: true });
    for (const section of ['ai', 'transcripts', 'app']) {
      await page.goto(`${APP}/teach/settings?section=${section}`);
      await page.locator('main').getByText(/Your computer|Automatic updates/).first().waitFor();
      await page.screenshot({ path: path.join(shots, `7-settings-${section}.png`), fullPage: true });
    }
  }

  await compareLook({ page, site: APP, teacher, shots, step });
  step('all good');
  console.log(readFileSync(path.join(data, 'debrief.log'), 'utf8').slice(-1500));
} catch (error) {
  console.error(error);
  if (existsSync(path.join(data, 'debrief.log')))
    console.error(readFileSync(path.join(data, 'debrief.log'), 'utf8').slice(-3000));
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) await shot(page, 'failed').catch(() => {});
  process.exitCode = 1;
} finally {
  if (app) await stop(app).catch(() => {});
  if (server) await stop(server).catch(() => {});
  await google.close();
  await ollama?.close();
  await sleep(1000);
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch {
    console.error('could not remove', work);
  }
  writeFileSync(path.join(shots, 'done.txt'), new Date().toISOString());
  process.exit();
}
