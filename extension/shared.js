import { APP_URL } from './config.js';

/** Sends a message to the background page ("bg") or the recorder page ("rec") and unwraps the answer. */
export async function send(to, type, data = {}) {
  const r = await chrome.runtime.sendMessage({ to, type, ...data });
  if (!r) throw new Error('The recorder did not answer. Try again.');
  if (!r.ok) throw new Error(r.error);
  return r.data;
}

/** Answers messages addressed to `name` with `handlers[type](message, sender)`. */
export function listen(name, handlers) {
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (m?.to !== name || !Object.hasOwn(handlers, m.type)) return undefined;
    Promise.resolve()
      .then(() => handlers[m.type](m, sender))
      .then(
        (data) => reply({ ok: true, data }),
        (e) => reply({ ok: false, error: e.message }),
      );
    return true;
  });
}

/** Calls the Debrief website as the signed-in teacher (their normal website session). */
export async function api(path, body) {
  let res;
  try {
    res = await fetch(APP_URL + path, {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      cache: 'no-store',
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw Object.assign(new Error("Couldn't reach Debrief. Check your internet and try again."), { code: 'OFFLINE' });
  }
  const json = await res.json().catch(() => null);
  if (json?.ok) return json.data;
  const code = json?.error?.code ?? 'UNKNOWN';
  const message =
    code === 'UNAUTHENTICATED'
      ? 'Sign in to Debrief, then try again.'
      : (json?.error?.message ?? 'Debrief had a problem. Try again in a moment.');
  throw Object.assign(new Error(message), { code });
}

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

const PLATFORMS = [
  ['Google Meet', /^https:\/\/meet\.google\.com\//],
  ['Zoom', /^https:\/\/([\w-]+\.)*zoom\.us\//],
  ['Microsoft Teams', /^https:\/\/teams\.(microsoft\.com|live\.com|cloud\.microsoft)\//],
  ['Webex', /^https:\/\/([\w-]+\.)*webex\.com\//],
];
export const platformOf = (url) => PLATFORMS.find(([, re]) => re.test(url ?? ''))?.[0] ?? null;

/** The part of a meeting link that identifies the meeting, so a tab can be matched to a scheduled class. */
export function meetingKey(url) {
  if (!url) return null;
  const meet = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/.exec(url);
  if (meet) return `meet:${meet[1]}`;
  const zoom = /zoom\.us\/(?:j|wc|wc\/join|s)\/(\d{9,12})/.exec(url);
  if (zoom) return `zoom:${zoom[1]}`;
  const teams = /(19(?::|%3a)meeting_[\w-]+)/i.exec(url);
  if (teams) return `teams:${teams[1].replace(/%3a/i, ':')}`;
  const webex = /webex\.com\/(?:meet|join)\/([\w.-]+)/.exec(url);
  return webex ? `webex:${webex[1]}` : null;
}

/** The class being taught now: the one with this meeting link, else the closest one running or about to start. */
export function matchClass(classes, url, now = Date.now()) {
  const key = meetingKey(url);
  const start = (c) => new Date(c.startsAt).getTime();
  const near = [...classes].sort((a, b) => Math.abs(start(a) - now) - Math.abs(start(b) - now));
  return (
    near.find((c) => key && meetingKey(c.meetingUrl) === key) ??
    near.find((c) => !c.meetingUrl && now > start(c) - 20 * 60_000 && now < start(c) + c.durationMin * 60_000) ??
    null
  );
}
