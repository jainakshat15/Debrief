import { LANGUAGES } from './draft.js';
import { api, clock, matchClass, platformOf, send } from './shared.js';

const main = document.getElementById('main');
const recent = document.getElementById('recent');

/** Small element builder: h('button', { class: 'primary', onclick }, 'Start') */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const note = (kind, text) => h('p', { class: `note ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, text);

/** A button that shows it is busy and puts any error under itself. */
function button(label, onclick, cls = '') {
  const error = h('p', { class: 'note bad', role: 'alert', hidden: true });
  const b = h('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', async () => {
    b.disabled = true;
    error.hidden = true;
    try {
      await onclick();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      b.disabled = false;
    }
  });
  return [b, error];
}

const screen = (title, text, ...rest) =>
  main.replaceChildren(h('h1', {}, title), h('p', { class: 'muted' }, text), ...rest.flat());
const open = (type, data) => async () => {
  await send('bg', type, data);
  window.close();
};

// ---------------------------------------------------------------- while recording

let timer = null;
async function showRecording() {
  const time = h('p', { class: 'timer', role: 'timer' }, '00:00');
  const live = h('p', { class: 'small muted' });
  const mic = h('p', { class: 'small muted' });
  const sound = h('p', { class: 'note warn', role: 'alert', hidden: true });
  const cap = h('p', { class: 'small muted' });
  const noMute = h(
    'div',
    { class: 'note bad stack', role: 'alert', hidden: true },
    'We can’t see your mute button, so your voice is not being recorded.',
  );
  noMute.append(...button('Record my voice anyway', () => send('bg', 'micAnyway'), 'link'));
  let hiddenNow = true;
  const capToggle = h('button', {
    type: 'button',
    class: 'link',
    hidden: true,
    onclick: async () => {
      const item = (await send('bg', 'items')).find((i) => i.status === 'recording');
      if (item) chrome.tabs.sendMessage(item.tabId, { type: 'captions', show: hiddenNow }).catch(() => {});
    },
  });
  main.replaceChildren(
    h('div', { class: 'row' }, h('span', { class: 'dot' }), h('h2', {}, 'Recording your class')),
    time,
    live,
    mic,
    noMute,
    sound,
    cap,
    capToggle,
    ...button(
      'Stop recording',
      async () => {
        clearInterval(timer);
        await send('bg', 'stop');
        await render();
      },
      'stop big',
    ),
    h('p', { class: 'small muted' }, 'It also stops by itself when the class ends. Keep Chrome open.'),
  );
  const update = async () => {
    const s = await send('bg', 'status').catch(() => null);
    if (!s) {
      clearInterval(timer);
      return void render();
    }
    time.textContent = s.time;
    live.textContent = s.live.length ? `Speaking: ${s.live.join(', ')}` : 'Nobody is speaking';
    mic.textContent = {
      none: 'Chrome is blocking your microphone, so your voice is not recorded.',
      on: 'Your voice is being recorded.',
      muted: 'You are muted, so your voice is not recorded.',
      waiting: 'Your voice is recorded once you are in the class and unmuted.',
      unknown: '',
    }[s.mic];
    sound.hidden = !s.silent && !s.speaker;
    sound.textContent = s.silent
      ? 'A student is speaking but no sound is reaching the recorder. Check that Meet isn’t muted in this tab.'
      : `The class is playing on your laptop’s main speaker, because Chrome couldn’t use “${s.speaker}”.`;
    noMute.hidden = s.mic !== 'unknown';
    const c = s.cap;
    const want = s.lang === 'en' ? 'English' : 'Hindi';
    hiddenNow = !!c?.hidden;
    cap.textContent =
      !c || c.status === 'off'
        ? ''
        : c.status === 'starting'
          ? 'Draft transcript: starting…'
          : c.status === 'failed'
            ? 'No draft transcript: captions couldn’t be turned on. Turn them on in Meet to get one.'
            : `Draft transcript is on (${LANGUAGES[s.lang]}).${c.langOk === true ? '' : ` Check that Meet’s caption language is ${want}.`}`;
    capToggle.hidden = c?.status !== 'on';
    capToggle.textContent = hiddenNow ? 'Show captions on my screen' : 'Hide captions from my screen';
    return undefined;
  };
  await update();
  clearInterval(timer);
  timer = setInterval(update, 500);
}

// ---------------------------------------------------------------- ready to record

async function showStart(session, tab) {
  const platform = platformOf(tab?.url);
  const micState = await navigator.permissions.query({ name: 'microphone' }).then(
    (p) => p.state,
    () => 'granted',
  );
  const micNote =
    micState === 'granted'
      ? null
      : h(
          'div',
          { class: 'note warn stack' },
          'Your own voice won’t be recorded until you allow the microphone.',
          h(
            'button',
            { type: 'button', class: 'link', onclick: () => chrome.tabs.create({ url: 'microphone.html' }) },
            'Allow microphone',
          ),
        );
  if (!/^https?:/.test(tab?.url ?? '')) {
    return screen(
      'Open your class first',
      'Join your Google Meet, Zoom, Teams or Webex class in this browser, then click the Debrief recorder again.',
      h('p', { class: 'small muted' }, 'For Zoom, Teams and Webex choose “Join from your browser”.'),
      micNote ?? [],
    );
  }

  const match = matchClass(session.classes, tab.url);
  const time = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const select = h(
    'select',
    { id: 'class' },
    h('option', { value: '' }, 'A new class'),
    session.classes.map((c) => h('option', { value: c.id, selected: c.id === match?.id }, `${c.title} · ${time(c.startsAt)}`)),
  );
  const title = h('input', { id: 'title', maxLength: 160, placeholder: 'e.g. Algebra revision' });
  const titleField = h('label', {}, 'Class title (you can leave this empty)', title);
  const sync = () => (titleField.hidden = select.value !== '');
  select.addEventListener('change', sync);
  sync();
  const { lang = 'mix' } = await chrome.storage.local.get('lang');
  const language = h(
    'select',
    { id: 'lang', onchange: () => chrome.storage.local.set({ lang: language.value }) },
    Object.entries(LANGUAGES).map(([value, label]) => h('option', { value, selected: value === lang }, label)),
  );

  main.replaceChildren(
    ...[
      h('div', {}, h('h1', {}, platform ? `Record this ${platform} class` : 'Record this tab')),
      platform
        ? null
        : note('warn', 'This isn’t a meeting we know. We record the tab, but can’t tell your students’ voices apart by name.'),
      h('label', {}, 'Which class is this?', select),
      titleField,
      platform === 'Google Meet' ? h('label', {}, 'Which language do you teach in?', language) : null,
      micNote,
      ...button(
        'Start recording',
        async () => {
          const cls = session.classes.find((c) => c.id === select.value);
          await send('bg', 'start', {
            tabId: tab.id,
            classId: cls?.id ?? null,
            title: cls?.title ?? title.value.trim(),
            teacher: session.user.name,
            owner: session.user.email,
            lang: language.value,
          });
          await render();
        },
        'primary big',
      ),
      h(
        'p',
        { class: 'small muted' },
        `Saved to “${session.drive.folder?.name ?? 'Debrief Classes'}” in your Google Drive. Tell your students you are recording.`,
      ),
    ].filter(Boolean),
  );
  return undefined;
}

// ---------------------------------------------------------------- recent recordings

/** Who is signed in. On a shared computer the voices and draft are only for the teacher who recorded them. */
let me = '';

/** For links that can be used again. */
const free = (type, id) => async () => {
  await send('bg', type, { id });
  await showRecent();
};

function row(item) {
  const when = new Date(item.startedAt).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  const link = (label, fn) => {
    const [b, error] = button(label, fn, 'link');
    return [b, error];
  };
  const percent = Math.round((item.progress ?? 0) * 100);
  const state = {
    saved: 'Waiting to upload',
    uploading: percent ? `Uploading ${percent}%` : 'Getting ready to upload',
    failed: '',
    done: 'Saved to Google Drive',
  }[item.status];
  let removing = false;
  return h(
    'div',
    { class: 'card item', 'data-status': item.status },
    h('b', {}, item.title || 'Class'),
    h('span', { class: 'small muted' }, [when, item.durationMs ? clock(item.durationMs) : '', state].filter(Boolean).join(' · ')),
    item.status === 'uploading' && h('div', { class: 'bar' }, h('i', { style: `width:${percent}%` })),
    item.note && h('span', { class: 'small muted' }, item.note),
    item.status === 'failed' && note('bad', item.error),
    h(
      'div',
      { class: 'actions' },
      item.status === 'done' &&
        link('Open in Debrief', open('openSite', { path: `/teach/classes/${item.savedClassId}?tab=recording` })),
      item.voices && item.owner === me && item.onMeeting && link('Draft transcript', free('draft', item.id)),
      item.voices && item.owner === me && link('Separate voices', free('voices', item.id)),
      item.status === 'failed' && link('Try again', () => send('bg', 'upload', { id: item.id })),
      item.status === 'failed' && /Sign in/.test(item.error) && link('Sign in', open('openSite', { path: '/sign-in' })),
      item.status === 'failed' && link('Save to this computer', () => send('bg', 'download', { id: item.id })),
      item.status === 'failed' &&
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            onclick: (e) => {
              if (removing) return void send('bg', 'remove', { id: item.id });
              removing = true;
              e.currentTarget.textContent = 'Delete this recording for good?';
              return undefined;
            },
          },
          'Delete',
        ),
    ),
  );
}

async function showRecent() {
  const items = (await send('bg', 'items'))
    .filter((i) => i.status !== 'recording')
    .filter((i, n) => n < 4 || i.status !== 'done');
  recent.hidden = items.length === 0;
  recent.replaceChildren(h('h2', {}, 'Your recordings'), ...items.map(row));
}
chrome.storage.onChanged.addListener((changes) => changes.items && void showRecent());

// ---------------------------------------------------------------- which screen

async function render() {
  if (await send('bg', 'status').catch(() => null)) return showRecording();
  let session;
  try {
    session = await api(`/api/extension/session?v=${chrome.runtime.getManifest().version}`);
  } catch (e) {
    if (e.code === 'UNAUTHENTICATED') {
      return screen(
        'Sign in to Debrief',
        'Use your teacher account on the website. The recorder signs in by itself after that.',
        button('Sign in', open('openSite', { path: '/sign-in?next=/teach/recorder' }), 'primary big'),
      );
    }
    if (e.code === 'FORBIDDEN') {
      return screen(
        'This account can’t record classes',
        'Sign in to the Debrief website with a teacher account.',
        button('Open Debrief', open('openSite'), 'primary big'),
      );
    }
    return screen('We couldn’t reach Debrief', e.message, button('Try again', render, 'primary big'));
  }
  document.getElementById('who').textContent = session.user.name;
  me = session.user.email;
  await showRecent();
  if (!session.recording) {
    return screen(
      'Class recording is off',
      `Turn on “Class recording” for ${session.workspace} in your Debrief settings. It’s free.`,
      button('Open settings', open('openSite', { path: '/teach/settings?section=features' }), 'primary big'),
    );
  }
  if (!session.drive.connected) {
    return screen(
      session.drive.needsReconnect ? 'Connect Google Drive again' : 'Connect Google Drive',
      'Your recordings are saved in your own Drive. You do this once, on the Debrief website.',
      button('Connect Google Drive', open('openSetup'), 'primary big'),
    );
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return showStart(session, tab);
}

screen('One moment…', 'Checking your Debrief account.');
void render();
void showRecent();
