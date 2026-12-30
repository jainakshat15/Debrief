/* eslint-disable no-console -- a command line script */
/**
 * Runs the real class recorder end to end in Chromium: download it from the website, connect Google Drive, record a
 * stand-in Google Meet page, upload (with one dropped connection), and play the video in Debrief.
 *
 *   npm run build && npm run test:recorder [-- <folder for screenshots>]
 *
 * Google is tests/support/fake-google.mjs; everything else is the real extension and the real app.
 * PW_EXECUTABLE=<path to chrome.exe> uses another Chromium.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startFakeGoogle } from '../support/fake-google.mjs';

const work = mkdtempSync(path.join(tmpdir(), 'debrief-recorder-'));
const shots = path.resolve(process.argv[2] ?? path.join(work, 'shots'));
mkdirSync(shots, { recursive: true });
const port = await new Promise((ok) => {
  const s = createServer().listen(0, () => {
    const { port: p } = s.address();
    s.close(() => ok(p));
  });
});
const APP = `http://localhost:${port}`;
const step = (text) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(6)}s  ${text}`);
const t0 = performance.now();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(what, fn, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out: ${what}`);
    await sleep(250);
  }
}

const google = await startFakeGoogle();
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
execFileSync('npm run db:seed', { env, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
step('database ready');
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env, stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  await until('the app', () => fetch(`${APP}/api/health`).then((r) => r.ok, () => false), 60_000);
  step('app ready');

  // The zip a teacher downloads, unzipped, is what gets loaded.
  const login = await fetch(`${APP}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: APP },
    body: JSON.stringify({ email: 'elena.brooks@example.com', password: 'Debrief!2026' }),
  });
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const zip = await fetch(`${APP}/api/extension/download`, { headers: { cookie } });
  assert.equal(zip.status, 200);
  writeFileSync(path.join(work, 'recorder.zip'), Buffer.from(await zip.arrayBuffer()));
  const tar = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'unzip';
  execFileSync(tar, process.platform === 'win32' ? ['-xf', 'recorder.zip'] : ['-q', 'recorder.zip'], { cwd: work });
  const ext = path.join(work, 'debrief-recorder');
  step('recorder downloaded');

  // The id Chrome derives from the key in the manifest: the first 16 bytes of its hash, written with a–p.
  const { key } = JSON.parse(readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  const id = [...hash].map((c) => 'abcdefghijklmnop'[parseInt(c, 16)]).join('');
  // The microphone is allowed up front: nobody is there to answer Chrome's question, and the usual test flag for it
  // (--use-fake-ui-for-media-stream) breaks tab capture.
  const profile = path.join(work, 'profile');
  mkdirSync(path.join(profile, 'Default'), { recursive: true });
  const allowed = { [`chrome-extension://${id}/,*`]: { setting: 1 } };
  writeFileSync(
    path.join(profile, 'Default', 'Preferences'),
    JSON.stringify({ profile: { content_settings: { exceptions: { media_stream_mic: allowed } } } }),
  );
  browser = await chromium.launchPersistentContext(profile, {
    headless: false,
    executablePath: process.env.PW_EXECUTABLE || undefined,
    viewport: null, // a simulated viewport would distort the recorded picture
    args: [
      '--headless=new',
      '--window-size=1280,900',
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--enable-unsafe-extension-debugging', // lets the test click the toolbar button
    ],
  });
  const worker = browser.serviceWorkers()[0] ?? (await browser.waitForEvent('serviceworker'));
  worker.on('console', (m) => console.error('recorder:', m.text()));
  /** Clicks the recorder's toolbar button while `page` is in front. */
  const clickToolbar = async (page) => {
    await page.bringToFront();
    const cdp = await browser.browser().newBrowserCDPSession();
    const { targetInfos } = await cdp.send('Target.getTargets', { filter: [{}] });
    const tab = targetInfos.find((t) => t.type === 'tab' && t.url === page.url());
    await cdp.send('Extensions.triggerAction', { id, targetId: tab.targetId });
  };
  const micPage = await until('the microphone page', () => browser.pages().find((p) => p.url().endsWith('/microphone.html')));
  await micPage.screenshot({ path: path.join(shots, '1-microphone.png') });
  step(`recorder installed (${id})`);

  const site = await browser.newPage();
  const popup = async (name, wait) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('popup:', e.message));
    await page.setViewportSize({ width: 360, height: 560 });
    await page.addInitScript(() => {
      // A popup sees the tab under it; opened as a page it would see itself.
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async (q) =>
        q.active ? (await query({})).filter((t) => t.url?.startsWith('https://meet.google.com/')) : query(q);
    });
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.getByText(wait).first().waitFor();
    await page.screenshot({ path: path.join(shots, `${name}.png`) });
    return page;
  };
  await (await popup('2-popup-signed-out', 'Sign in to Debrief')).close();
  step('popup asks to sign in');

  assert.equal((await browser.request.post(`${APP}/api/auth/sign-in/email`, { headers: { origin: APP }, data: { email: 'elena.brooks@example.com', password: 'Debrief!2026' } })).status(), 200);
  await (await popup('3-popup-no-drive', 'Connect Google Drive')).close();
  step('popup knows the website sign-in, asks for Drive');

  // The microphone page leads to setup on the website.
  await micPage.bringToFront(); // Chrome answers microphone requests only for the tab in front
  await Promise.all([browser.waitForEvent('page'), micPage.getByRole('button', { name: 'Allow microphone' }).click()]);
  const setup = await until('the setup page', () => browser.pages().find((p) => p.url().includes('/teach/recorder')));
  await setup.locator('[data-testid="step-install"][data-done="true"]').waitFor();
  await setup.screenshot({ path: path.join(shots, '4-setup.png'), fullPage: true });
  await setup.getByRole('link', { name: /Connect Google Drive/ }).or(setup.getByRole('button', { name: /Connect Google Drive/ })).first().click();
  await setup.locator('[data-testid="step-folder"][data-done="true"]').waitFor();
  await setup.screenshot({ path: path.join(shots, '5-setup-done.png'), fullPage: true });
  await setup.close();
  step('website sees the recorder; Drive connected');

  await browser.route('https://meet.google.com/**', (r) =>
    r.fulfill({ contentType: 'text/html', body: readFileSync(new URL('./meet.html', import.meta.url), 'utf8') }),
  );
  const meet = await browser.newPage();
  await meet.goto('https://meet.google.com/abc-defg-hij');
  await clickToolbar(meet);
  const pop = await popup('6-popup-ready', 'Start recording');
  await pop.getByLabel(/Class title/).fill('Recorder test class');
  await pop.getByRole('button', { name: 'Start recording' }).click();
  const timer = pop.locator('.timer');
  const refused = pop.locator('.note.bad:visible');
  await timer.or(refused).first().waitFor();
  if (await refused.count()) throw new Error(`The recorder said: ${await refused.first().textContent()}`);
  const at = async () => (await pop.evaluate(() => chrome.runtime.sendMessage({ to: 'bg', type: 'status' }))).data;
  await until('two seconds', async () => (await at()).ms > 2000);
  // Captions come on by themselves, in the class language (Hindi for a mixed class), without showing on the screen.
  await until('hidden captions in Hindi', async () => {
    const { cap } = await at();
    return cap?.status === 'on' && cap.langOk === true && cap.hidden;
  });
  assert.equal(await meet.evaluate(() => window.captionsOn && window.captionLanguage), 'Hindi');
  assert.equal(await meet.evaluate(() => getComputedStyle(document.querySelector('#captions [role="region"]')).opacity), '0');
  assert.equal((await at()).mic, 'muted');
  const spoke = [['Aarav Patel', 2], ['Sneha Iyer', 3]];
  for (const [who, pid] of spoke) {
    await meet.evaluate((p) => window.speak(p), pid);
    await until(`${who} speaking`, async () => (await at()).live.includes(who));
    if (pid === 2) await pop.screenshot({ path: path.join(shots, '7-popup-recording.png') });
    // Captions grow while someone speaks, and the last words change.
    for (const text of ['The answer', 'The answer is for tea', 'The answer is forty two.']) {
      await meet.evaluate(([name, t]) => window.caption(name, t), [who, text]);
      await sleep(1000);
    }
    await meet.evaluate(() => window.speak(null));
    await sleep(2000);
  }
  // The teacher unmutes (the test microphone beeps), then mutes: only the part in between may be recorded.
  await meet.evaluate(() => window.mute(false));
  await until('the microphone is on', async () => (await at()).mic === 'on');
  await sleep(4000);
  await meet.evaluate(() => window.mute(true));
  await until('the microphone is off', async () => (await at()).mic === 'muted', 1000);
  const mutedAgain = (await at()).ms;
  await sleep(3000);
  step('recorded two people speaking, and the teacher only while unmuted');

  // Someone else signs in before the class ends: the recording waits for its own teacher.
  const signIn = async (email) =>
    assert.equal((await browser.request.post(`${APP}/api/auth/sign-in/email`, { headers: { origin: APP }, data: { email, password: 'Debrief!2026' } })).status(), 200);
  await signIn('rahul.mehta@brightpath.example');
  await meet.evaluate(() => document.getElementById('leave').remove());
  await pop.getByText('This class was recorded by elena.brooks@example.com').waitFor();
  assert.ok(![...google.state.files.values()].some((f) => f.mimeType === 'video/webm'));
  await pop.screenshot({ path: path.join(shots, '8a-popup-other-account.png') });
  const other = await popup('8b-popup-other-account', 'Recorder test class');
  await other.locator('#who').getByText('Rahul').waitFor();
  assert.equal(await other.getByRole('button', { name: /Draft transcript|Separate voices/ }).count(), 0, 'not for someone else');
  await other.close();

  // Back with the right account it uploads, across one lost connection.
  await signIn('elena.brooks@example.com');
  google.state.dropNextChunk = true;
  await pop.getByRole('button', { name: 'Try again' }).click();
  await pop.locator('[data-status="done"]').waitFor({ timeout: 60_000 });
  await pop.screenshot({ path: path.join(shots, '8-popup-done.png') });
  assert.ok(google.state.chunks >= 2, 'the dropped piece was sent again');
  const drive = [...google.state.files.values()];
  assert.ok(drive.find((f) => f.mimeType === 'video/webm')?.data.length > 50_000);
  console.log(String(drive.find((f) => f.mimeType === 'text/plain')?.data));
  assert.deepEqual(
    await pop.evaluate(async () => {
      const names = [];
      for await (const n of (await navigator.storage.getDirectory()).keys()) names.push(n);
      return names.map((n) => n.slice(n.indexOf('.') + 1)).sort();
    }),
    ['json', 'students.webm', 'teacher.webm'],
    'the video is gone; the voices and the draft stay for two weeks',
  );
  const mine = await popup('8c-popup-mine', 'Draft transcript');
  const save = async (label) => {
    const before = await pop.evaluate(async () => (await chrome.downloads.search({})).map((d) => d.id));
    await mine.getByRole('button', { name: label }).click();
    const files = await until(`${label} saved`, async () => {
      const all = (await pop.evaluate(() => chrome.downloads.search({}))).filter((d) => !before.includes(d.id));
      return all.length >= (label === 'Separate voices' ? 2 : 1) && all.every((d) => d.state === 'complete') && all;
    });
    return files.map((f) => ({ size: f.fileSize, data: () => readFileSync(f.filename) }));
  };
  const [draft] = await save('Draft transcript');
  const draftText = String(draft.data());
  console.log(draftText);
  for (const [who] of spoke) assert.match(draftText, new RegExp(`${who}: The answer is forty two\\.`));
  assert.ok(!draftText.includes('for tea'), 'words Meet corrected are gone');
  assert.match(draftText, /Class language: Hindi and English mix/);
  for (const v of await save('Separate voices')) assert.ok(v.size > 5_000);
  step('draft transcript and separate voices saved to the computer');

  // Two weeks later they are deleted.
  await pop.evaluate(async () => {
    const { items } = await chrome.storage.local.get('items');
    items[0].startedAt -= 15 * 24 * 3600_000;
    await chrome.storage.local.set({ items });
    await chrome.alarms.create('retry', { when: Date.now() + 500 });
  });
  await until('old voices deleted', () =>
    pop.evaluate(async () => {
      for await (const _ of (await navigator.storage.getDirectory()).keys()) return false;
      return true;
    }), 70_000);
  step('old voices deleted by themselves');
  step('stopped by itself, uploaded to Drive');

  const [item] = (await pop.evaluate(() => chrome.storage.local.get('items'))).items;
  await site.goto(`${APP}/teach/classes/${item.savedClassId}?tab=recording`);
  const video = site.locator('video').first();
  await video.waitFor();
  const seen = await video.evaluate(async (v) => {
    v.muted = true;
    if (!(v.readyState >= 1)) await new Promise((ok, no) => ((v.onloadedmetadata = ok), (v.onerror = () => no(new Error(v.error?.message)))));
    const { duration } = v;
    const target = duration * 0.7;
    await new Promise((ok) => ((v.onseeked = ok), (v.currentTime = target)));
    return { duration, off: Math.abs(v.currentTime - target), width: v.videoWidth, height: v.videoHeight };
  });
  console.log('video', seen);
  assert.ok(Number.isFinite(seen.duration) && seen.duration > 10 && seen.off < 0.5, 'the video can be jumped around in');
  await site.screenshot({ path: path.join(shots, '9-class.png'), fullPage: true });
  for (const [name] of spoke) await site.getByText(name.split(' ')[0]).filter({ visible: true }).first().waitFor();

  // The noted times must match the sound in the saved video, or a transcript could never be matched to people.
  const heard = await site.evaluate(async (src) => {
    const parts = [];
    for (let from = 0, size = 1; from < size; ) {
      const res = await fetch(src, { headers: { range: `bytes=${from}-` } });
      const part = await res.arrayBuffer();
      size = Number(res.headers.get('content-range').split('/')[1]);
      from += part.byteLength;
      parts.push(part);
    }
    const audio = await new AudioContext().decodeAudioData(await new Blob(parts).arrayBuffer());
    const wave = audio.getChannelData(0);
    const every = Math.round(audio.sampleRate / 50);
    const turns = [];
    for (let i = 0; i + every < wave.length; i += every) {
      let peak = 0;
      for (let j = i; j < i + every; j++) peak = Math.max(peak, Math.abs(wave[j]));
      if (peak < 0.05) continue;
      const t = (i / audio.sampleRate) * 1000;
      const last = turns.at(-1);
      if (last && t - last.end < 500) last.end = t;
      else turns.push({ start: t, end: t });
    }
    return turns.map((t) => ({ start: Math.round(t.start), end: Math.round(t.end) }));
  }, await video.evaluate((v) => v.currentSrc));
  const ms = (t) => t.split(':').reduce((n, x) => n * 60 + Number(x), 0) * 1000;
  const noted = [...String(drive.find((f) => f.mimeType === 'text/plain')?.data).matchAll(/([\d:.]+) --> ([\d:.]+) +(.+)/g)].map(
    ([, start, end, who]) => ({ who: who.trim(), start: ms(start), end: ms(end) }),
  );
  console.log({ heard, noted });
  const students = noted.filter((n) => n.who !== 'Elena Brooks');
  assert.deepEqual(students.map((n) => n.who), spoke.map(([who]) => who));
  const teacher = heard.slice(students.length);
  assert.ok(teacher.length > 0, 'the teacher is heard while unmuted');
  assert.ok(teacher.every((h) => h.end < mutedAgain + 300), 'and not after muting');
  students.forEach((n, i) => {
    assert.ok(Math.abs(n.start - heard[i].start) < 900 && Math.abs(n.end - heard[i].end) < 900, `${n.who} is noted at the right moment`);
  });
  step('played in Debrief. All good.');
} finally {
  await browser?.close().catch(() => {});
  server.kill();
  await google.close();
}
console.log(`Screenshots: ${shots}`);
process.exit(0);
