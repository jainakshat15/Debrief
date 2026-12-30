import { APP_URL } from './config.js';
import { listen, meetingKey, platformOf } from './shared.js';

/** Keeps the list of recordings and starts the recorder page. */
const SETUP = `${APP_URL}/teach/recorder`;

// ---------------------------------------------------------------- recordings list (one write at a time)

let queue = Promise.resolve();
const items = async () => (await chrome.storage.local.get('items')).items ?? [];
function change(fn) {
  const run = async () => {
    const list = await items();
    const next = fn(list) ?? list;
    // With `voices` its voice files are still on this laptop: `tidy` needs the item to delete them.
    await chrome.storage.local.set({ items: next.filter((i, n) => n < 50 || i.status !== 'done' || i.voices) });
  };
  queue = queue.then(run, run);
  return queue;
}
const patch = (id, changes) =>
  change((list) => {
    const item = list.find((i) => i.id === id);
    if (item) Object.assign(item, changes);
  });
const find = async (id) => {
  const item = (await items()).find((i) => i.id === id);
  if (!item) throw new Error('This recording is no longer here.');
  return item;
};

// ---------------------------------------------------------------- recorder page

const hasRecorder = async () => (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0;
let opening = null;
async function recorder(type, data = {}) {
  if (!(await hasRecorder())) {
    opening ??= chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['USER_MEDIA', 'BLOBS'],
        justification: 'Records the class tab and uploads the finished video.',
      })
      .finally(() => (opening = null));
    await opening;
  }
  const r = await chrome.runtime.sendMessage({ to: 'rec', type, ...data });
  if (!r?.ok) throw new Error(r?.error ?? 'The recorder did not answer. Try again.');
  return r.data;
}

function badge(text) {
  void chrome.action.setBadgeBackgroundColor({ color: '#be3328' });
  void chrome.action.setBadgeTextColor({ color: '#ffffff' });
  void chrome.action.setBadgeText({ text });
}

// ---------------------------------------------------------------- actions

async function start({ tabId, title, classId, teacher, owner, lang }) {
  if ((await hasRecorder()) && (await recorder('status'))) throw new Error('A recording is already running.');
  const tab = await chrome.tabs.get(tabId);
  let streamId;
  try {
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  } catch {
    throw new Error('Chrome didn’t let Debrief record this tab. Reload the page, join again, then start.');
  }
  const id = crypto.randomUUID();
  const { mic } = await recorder('start', { id, streamId, tabId, teacher, lang, meeting: !!platformOf(tab.url) });
  await change((list) => [
    {
      id,
      tabId,
      title,
      classId,
      owner,
      lang,
      voices: true,
      meetingUrl: meetingKey(tab.url) ? tab.url : null,
      onMeeting: !!platformOf(tab.url),
      startedAt: Date.now(),
      status: 'recording',
      progress: 0,
      error: '',
      note: '',
    },
    ...list,
  ]);
  badge('REC');
  // A meeting that was open before the recorder was installed doesn't have the page reader yet.
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['meeting.js'] }).catch(() => {});
  chrome.tabs.sendMessage(tabId, { type: 'watch', on: true, lang }).catch(() => {});
  return { mic };
}

async function finished({ id, durationMs, note }) {
  const item = await find(id);
  badge('');
  chrome.tabs.sendMessage(item.tabId, { type: 'watch', on: false }).catch(() => {});
  await patch(id, { durationMs, note, status: 'saved' });
  void upload({ id });
}

async function upload({ id }) {
  await patch(id, { status: 'uploading', error: '' });
  await recorder('upload', { item: await find(id) });
}

async function retryAll() {
  for (const i of await items()) if (i.status === 'saved' || i.status === 'failed') await upload(i);
}

/** Chrome was closed or crashed: keep what was saved and carry on with uploads. */
async function recover() {
  if (await hasRecorder()) return;
  await change((list) => {
    for (const i of list) {
      if (i.status === 'recording')
        Object.assign(i, { status: 'saved', note: 'Chrome closed while recording. We kept everything up to then.' });
      if (i.status === 'uploading') i.status = 'saved';
    }
  });
  badge('');
  await retryAll();
}

/** The voices and draft stay on the laptop for two weeks, then they are deleted. */
const KEEP_MS = 14 * 24 * 60 * 60_000;
async function tidy() {
  for (const i of await items()) {
    if (i.status !== 'done' || !i.voices || Date.now() - i.startedAt < KEEP_MS) continue;
    await recorder('remove', { id: i.id });
    await patch(i.id, { voices: false });
  }
}
async function closeIfIdle() {
  if ((await hasRecorder()) && !(await recorder('busy'))) await chrome.offscreen.closeDocument().catch(() => {});
}
const fileName = (item) =>
  `${item.title || 'Class'} ${new Date(item.startedAt).toISOString().slice(0, 10)}`.replace(/[\\/:*?"<>|~]+/g, ' ');

async function openSite(path = '') {
  await chrome.tabs.create({ url: APP_URL + path });
}

/** Back to the setup page the teacher came from, or a new one. */
async function openSetup() {
  const [open] = await chrome.tabs.query({ url: `${new URL(APP_URL).origin.replace(/:\d+$/, '')}/teach/recorder*` });
  if (!open) return void (await chrome.tabs.create({ url: SETUP }));
  await chrome.tabs.update(open.id, { active: true });
  await chrome.windows.update(open.windowId, { focused: true });
}

listen('bg', {
  start,
  stop: () => recorder('stop'),
  finished,
  upload,
  patch: ({ id, changes }) => patch(id, changes),
  status: async () => ((await hasRecorder()) ? recorder('status') : null),
  items,
  remove: async ({ id }) => {
    await recorder('remove', { id });
    await change((list) => list.filter((i) => i.id !== id));
  },
  download: async ({ id }) => {
    const item = await find(id);
    const url = await recorder('blobUrl', { id });
    await chrome.downloads.download({ url, filename: `${fileName(item)}.webm` });
  },
  draft: async ({ id }) => {
    const item = await find(id);
    await chrome.downloads.download({
      url: await recorder('draft', { item }),
      filename: `${fileName(item)} draft transcript.txt`,
    });
  },
  voices: async ({ id }) => {
    const item = await find(id);
    const files = Object.entries(await recorder('voices', { id }));
    if (!files.length) throw new Error('The separate voices are no longer on this laptop.');
    for (const [voice, url] of files) await chrome.downloads.download({ url, filename: `${fileName(item)} ${voice} voice.webm` });
  },
  micAnyway: () => recorder('micAnyway'),
  watching: async (_m, sender) => {
    const item = (await items()).find((i) => i.status === 'recording' && i.tabId === sender.tab?.id);
    return item ? { lang: item.lang } : null;
  },
  openSite: ({ path }) => openSite(path),
  openSetup,
  idle: closeIfIdle,
});

// Leaving the meeting site ends the recording (closing the tab does too).
// Chrome hides the address of sites we have no access to, so "no address" also means "not the meeting any more".
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.status && !info.url) return;
  const item = (await items()).find((i) => i.status === 'recording' && i.tabId === tabId);
  if (!item?.onMeeting) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!platformOf(tab?.pendingUrl ?? tab?.url) || !platformOf(tab?.url)) await recorder('stop');
});

chrome.runtime.onStartup.addListener(() => void recover());
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // Pages that are already open get their scripts now instead of after a reload.
  for (const { matches, js, all_frames: allFrames } of chrome.runtime.getManifest().content_scripts) {
    for (const tab of await chrome.tabs.query({ url: matches })) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: !!allFrames }, files: js }).catch(() => {});
    }
  }
  await chrome.alarms.create('retry', { periodInMinutes: 15 });
  await recover();
  if (reason === 'install') await chrome.tabs.create({ url: 'microphone.html' });
});
chrome.alarms.onAlarm.addListener(async () => {
  if ((await hasRecorder()) && (await recorder('status'))) return; // never while a class is being recorded
  await retryAll();
  await tidy();
  await closeIfIdle();
});
