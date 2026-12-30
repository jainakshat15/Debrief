import { api, clock, listen, send } from './shared.js';
import { draftText } from './draft.js';
import { SpeakerTracker } from './tracker.js';
import { makeSeekable } from './webm.js';

/** The hidden page that records the tab and uploads finished videos. One recording at a time. */
let rec = null;

// ---------------------------------------------------------------- files (private to this extension)

const dir = () => navigator.storage.getDirectory();
const readFile = async (name) => (await (await dir()).getFileHandle(name)).getFile();
async function writeJson(name, data) {
  const w = await (await (await dir()).getFileHandle(name, { create: true })).createWritable();
  await w.write(JSON.stringify(data));
  await w.close();
}
const VOICES = ['teacher', 'students'];
/** `keepVoices`: the video is safe in Drive, but the voices stay for making the transcript on this laptop. */
async function removeFiles(id, keepVoices = false) {
  const root = await dir();
  const names = keepVoices ? [`${id}.webm`] : [`${id}.webm`, `${id}.json`, ...VOICES.map((v) => `${id}.${v}.webm`)];
  for (const name of names) await root.removeEntry(name).catch(() => {});
}
async function speakersOf(id) {
  try {
    return JSON.parse(await (await readFile(`${id}.json`)).text());
  } catch {
    return { durationMs: 0, participants: [], turns: [] };
  }
}

// ---------------------------------------------------------------- recording

function level(analyser, buf) {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  return Math.sqrt(sum / buf.length);
}

const stopTracks = (...streams) => streams.forEach((s) => s?.getTracks().forEach((t) => t.stop()));

async function start({ id, streamId, tabId, teacher, meeting, lang }) {
  if (rec) throw new Error('A recording is already running.');
  const source = { chromeMediaSource: 'tab', chromeMediaSourceId: streamId };
  const tab = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: source },
    video: { mandatory: { ...source, maxWidth: 1280, maxHeight: 720, maxFrameRate: 15 } },
  });
  const mic = await navigator.mediaDevices
    .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    .catch(() => null);

  const audio = new AudioContext();
  await audio.resume();
  const mix = audio.createMediaStreamDestination();
  const listenTo = (node) => {
    const a = audio.createAnalyser();
    a.fftSize = 2048;
    node.connect(a);
    return a;
  };
  const tabNode = audio.createMediaStreamSource(tab);
  tabNode.connect(audio.destination); // Chrome mutes a captured tab; this keeps the class audible.
  tabNode.connect(mix);
  const gain = audio.createGain();
  gain.gain.value = 0; // opened only while the meeting shows the teacher as unmuted
  if (mic) audio.createMediaStreamSource(mic).connect(gain);
  gain.connect(mix);

  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  const recorder = new MediaRecorder(new MediaStream([...tab.getVideoTracks(), ...mix.stream.getAudioTracks()]), {
    mimeType,
    videoBitsPerSecond: 900_000,
    audioBitsPerSecond: 64_000,
    videoKeyFrameIntervalDuration: 5000,
  });
  const writer = new Worker('writer.js');
  // Two extra voice-only files for the transcript: the teacher's microphone, and everyone else in the call.
  const voice = (name, node) => {
    const to = audio.createMediaStreamDestination();
    to.channelCount = 1;
    node.connect(to);
    return {
      name,
      writer: new Worker('writer.js'),
      recorder: new MediaRecorder(to.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32_000 }),
    };
  };
  const voices = [voice('students', tabNode), ...(mic ? [voice('teacher', gain)] : [])];
  const r = {
    id,
    tabId,
    meeting,
    tab,
    mic,
    audio,
    gain,
    recorder,
    writer,
    voices,
    lang,
    captions: new Map(),
    cap: null,
    sceneTime: -Infinity,
    speaker: '',
    speakerOk: true,
    silentFor: 0,
    micAnyway: false,
    callMeter: listenTo(tabNode),
    micMeter: mic ? listenTo(gain) : null,
    buf: new Float32Array(2048),
    tracker: new SpeakerTracker(teacher),
    startedAt: Date.now(),
    savedAt: 0,
    wasInCall: false,
    outSince: null,
    stopping: null,
    note: '',
  };
  try {
    const open = (w, name, tick) =>
      new Promise((ok, no) => {
        w.onmessage = ({ data }) => (data.type === 'opened' ? ok() : data.type === 'error' && no(new Error(data.message)));
        w.postMessage({ type: 'open', name, tick });
      });
    await Promise.all([open(writer, `${id}.webm`, true), ...voices.map((v) => open(v.writer, `${id}.${v.name}.webm`, false))]);
  } catch (e) {
    stopTracks(tab, mic);
    void audio.close();
    throw e;
  }
  rec = r;
  writer.onmessage = ({ data }) => {
    if (data.type === 'tick') tick(r);
    if (data.type === 'closed') r.onClosed?.();
    if (data.type === 'error' && !r.note) {
      r.note = `Recording stopped early: ${data.message}`;
      void stop();
    }
  };
  for (const v of voices) {
    v.writer.onmessage = ({ data }) => {
      if (data.type === 'closed') v.onClosed?.();
      if (data.type === 'error' && !r.note) r.note = `The separate voices stopped early: ${data.message}`;
    };
    v.recorder.ondataavailable = (e) => e.data.size && v.writer.postMessage({ type: 'chunk', blob: e.data });
  }
  recorder.ondataavailable = (e) => e.data.size && writer.postMessage({ type: 'chunk', blob: e.data });
  recorder.onerror = () => {
    r.note = 'Recording stopped early.';
    void stop();
  };
  tab.getVideoTracks()[0].onended = () => void stop(); // the tab was closed
  // Time zero of the video. Not the recorder's "start" event: Chrome sends that with the first saved piece, 2 s later.
  r.startedAt = Date.now();
  recorder.start(2000);
  for (const v of voices) v.recorder.start(5000);
  return { mic: !!mic };
}

/**
 * The teacher's voice is recorded only while the meeting itself is sending it.
 * 'on' | 'muted' | 'waiting' (not in the class yet, or the page went quiet) | 'unknown' (no mute button found: stays off)
 */
function micState(r) {
  if (!r.meeting) return 'on'; // not a meeting site: there is no mute button to follow
  if (!r.wasInCall || r.outSince !== null || Date.now() - r.sceneTime > 5000) return 'waiting';
  const { muted } = r.tracker.scene;
  if (muted === true) return 'muted';
  return muted === false || r.micAnyway ? 'on' : 'unknown';
}
/** Plays the class on the speaker or headset the teacher chose in the meeting, not on the laptop's default one. */
async function followSpeaker(r, label) {
  if (r.speaker === label) return;
  r.speaker = label;
  const devices = label ? await navigator.mediaDevices.enumerateDevices().catch(() => []) : [];
  const id = devices.find((d) => d.kind === 'audiooutput' && d.label === label)?.deviceId ?? '';
  try {
    await r.audio.setSinkId(id);
    r.speakerOk = !label || !!id;
  } catch {
    r.speakerOk = false;
  }
}
const setMic = (r) => (r.gain.gain.value = micState(r) === 'on' ? 1 : 0);

const recordingData = (r, t) => ({
  diag: r.diag,
  ...r.tracker.result(t),
  captions: [...r.captions.values()].map((c) => ({ ...c, name: r.tracker.label(c.name) })),
});

function tick(r) {
  if (r.stopping) return;
  const t = Date.now() - r.startedAt;
  setMic(r);
  if (r.audio.state === 'suspended') void r.audio.resume();
  const call = level(r.callMeter, r.buf);
  // The page shows a student speaking, but no sound arrives.
  const shown = t - r.tracker.sceneAt < 1500 && r.tracker.scene.active.some((n) => !r.tracker.isSelf(n));
  if (call > 0.001) r.silentFor = 0;
  else if (shown && r.tracker.self) r.silentFor += 200;
  r.tracker.tick(t, micState(r) === 'on' ? level(r.micMeter, r.buf) : 0, call);
  if (r.outSince !== null && Date.now() - r.outSince > 6000) void stop(); // the meeting ended
  if (t - r.savedAt > 10_000) {
    r.savedAt = t;
    void writeJson(`${r.id}.json`, recordingData(r, t)).catch(() => {});
  }
}

function scene({ state, page, captions = [] }, sender) {
  const r = rec;
  if (!r || r.stopping || sender.tab?.id !== r.tabId) return undefined;
  if (state.inCall) {
    r.wasInCall = true;
    r.outSince = null;
    r.sceneTime = Date.now();
    r.cap = state.cap;
    if (state.cap?.diag) r.diag = state.cap.diag;
    void followSpeaker(r, state.speaker ?? '');
    const t = r.sceneTime - r.startedAt;
    r.tracker.see(t, state);
    for (const c of captions) {
      const id = `${page}:${c.id}`;
      const o = r.captions.get(id);
      if (!o) r.captions.set(id, { name: c.name, text: c.text, start: t, marks: [[0, t]] });
      else {
        const last = o.marks.at(-1);
        if (t - last[1] > 1500 && c.text.length > o.text.length) o.marks.push([o.text.length, t]);
        Object.assign(o, { name: c.name, text: c.text });
      }
    }
  } else if (r.wasInCall) r.outSince ??= Date.now();
  setMic(r); // at once, not at the next tick: the teacher may have just muted
  return { mic: r.mic ? micState(r) : 'none' };
}

function stop() {
  const r = rec;
  if (!r) return Promise.resolve();
  r.stopping ??= (async () => {
    const durationMs = Date.now() - r.startedAt;
    if (r.recorder.state !== 'inactive') {
      await new Promise((ok) => {
        r.recorder.onstop = ok;
        r.recorder.stop();
      });
    }
    await new Promise((ok) => {
      r.onClosed = ok;
      setTimeout(ok, 15_000);
      r.writer.postMessage({ type: 'close' });
    });
    await Promise.all(
      r.voices.map(async (v) => {
        if (v.recorder.state !== 'inactive') {
          await new Promise((ok) => {
            v.recorder.onstop = ok;
            v.recorder.stop();
          });
        }
        await new Promise((ok) => {
          v.onClosed = ok;
          setTimeout(ok, 15_000);
          v.writer.postMessage({ type: 'close' });
        });
        v.writer.terminate();
      }),
    );
    r.writer.terminate();
    stopTracks(r.tab, r.mic);
    void r.audio.close();
    await writeJson(`${r.id}.json`, recordingData(r, durationMs));
    rec = null;
    await send('bg', 'finished', { id: r.id, durationMs, note: r.note });
  })();
  return r.stopping;
}

// ---------------------------------------------------------------- upload: straight to the teacher's Google Drive

const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KB
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const EXPIRED = Symbol('expired');

const put = (url, range, body) => fetch(url, { method: 'PUT', headers: { 'content-range': range }, body }).catch(() => null);

/** Sends the file from wherever Google says it stopped. Returns the Drive file id, or EXPIRED for a dead link. */
async function sendFile(url, blob, onProgress) {
  let res = await put(url, `bytes */${blob.size}`);
  let fails = 0;
  for (;;) {
    if (res?.ok) return (await res.json()).id;
    if (res?.status === 308) {
      const range = res.headers.get('range');
      const at = range ? Number(range.split('-')[1]) + 1 : 0;
      onProgress(at / blob.size);
      const end = Math.min(at + CHUNK, blob.size);
      res = await put(url, `bytes ${at}-${end - 1}/${blob.size}`, blob.slice(at, end));
      if (res?.ok || res?.status === 308) {
        fails = 0;
        continue;
      }
    }
    if (res && [404, 410].includes(res.status)) return EXPIRED;
    if (res && res.status < 500 && res.status !== 429 && res.status !== 308) {
      const detail = await res.text().catch(() => '');
      throw new Error(
        /storageQuotaExceeded/.test(detail)
          ? 'Your Google Drive is full. Free some space, then try again.'
          : `Google Drive refused the video (${res.status}). Try again.`,
      );
    }
    if (++fails > 6) throw new Error('The upload kept stopping. Check your internet, then try again.');
    await wait(1000 * 2 ** fails);
    res = await put(url, `bytes */${blob.size}`);
  }
}

const uploading = new Set();

async function upload({ item }) {
  if (uploading.has(item.id)) return;
  uploading.add(item.id);
  const patch = (changes) => send('bg', 'patch', { id: item.id, changes });
  try {
    // On a shared computer someone else may be signed in now: their Drive must not get this class.
    const { user } = await api('/api/extension/session');
    if (user.email !== item.owner)
      throw new Error(`This class was recorded by ${item.owner}. Sign in with that account to upload it.`);
    const speakers = await speakersOf(item.id);
    const { blob, durationMs } = await makeSeekable(await readFile(`${item.id}.webm`));
    if (!blob.size) throw new Error('This recording is empty.');
    const about = {
      clientId: item.id,
      title: item.title,
      classId: item.classId,
      startedAt: new Date(item.startedAt).toISOString(),
    };
    let { driveFileId, uploadUrl } = item;
    for (let tries = 0; !driveFileId; tries++) {
      if (!uploadUrl) {
        ({ uploadUrl } = await api('/api/extension/uploads', { ...about, mimeType: 'video/webm', sizeBytes: blob.size }));
        await patch({ uploadUrl });
      }
      const sent = await sendFile(uploadUrl, blob, (progress) => void patch({ progress }));
      if (sent === EXPIRED) {
        if (tries > 1) throw new Error('Google Drive refused the video. Try again.');
        uploadUrl = null;
        continue;
      }
      driveFileId = sent;
      await patch({ driveFileId, progress: 1 });
    }
    const saved = await api('/api/extension/recordings', {
      ...about,
      driveFileId,
      durationMs: durationMs || speakers.durationMs,
      meetingUrl: item.meetingUrl,
      participants: speakers.participants,
      turns: speakers.turns,
    });
    await patch({ status: 'done', savedClassId: saved.classId, error: '' });
    await removeFiles(item.id, true);
  } catch (e) {
    await patch({ status: 'failed', error: e.message });
  } finally {
    uploading.delete(item.id);
    void send('bg', 'idle').catch(() => {});
  }
}

/** Files handed to Chrome's downloads: this page has to stay open until they are saved. */
let servingUntil = 0;
function serve(blob) {
  const url = URL.createObjectURL(blob);
  servingUntil = Date.now() + 10 * 60_000;
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  return url;
}

listen('rec', {
  start,
  stop,
  scene,
  upload: (m) => void upload(m), // carries on in the background; progress goes to the background page
  remove: ({ id }) => removeFiles(id),
  micAnyway: () => {
    if (rec) rec.micAnyway = true;
  },
  draft: async ({ item }) => serve(new Blob([draftText(item, await speakersOf(item.id))], { type: 'text/plain' })),
  voices: async ({ id }) => {
    const out = {};
    for (const v of VOICES) {
      const file = await readFile(`${id}.${v}.webm`).catch(() => null);
      if (file?.size) out[v] = serve(file.slice(0, file.size, 'audio/webm'));
    }
    return out;
  },
  blobUrl: async ({ id }) => {
    const { blob } = await makeSeekable(await readFile(`${id}.webm`));
    return serve(blob);
  },
  busy: () => !!rec || uploading.size > 0 || Date.now() < servingUntil,
  status: () =>
    rec && {
      id: rec.id,
      ms: Date.now() - rec.startedAt,
      time: clock(Date.now() - rec.startedAt),
      live: rec.tracker.live,
      people: rec.tracker.people.size,
      mic: rec.mic ? micState(rec) : 'none',
      speaker: rec.speakerOk ? '' : rec.speaker,
      silent: rec.silentFor > 5000,
      cap: rec.meeting ? rec.cap : null,
      lang: rec.lang,
      stopping: !!rec.stopping,
    },
});
