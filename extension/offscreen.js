import { api, clock, listen, send } from './shared.js';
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
async function removeFiles(id) {
  const root = await dir();
  for (const name of [`${id}.webm`, `${id}.json`]) await root.removeEntry(name).catch(() => {});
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

async function start({ id, streamId, tabId, teacher, meeting }) {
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
  gain.gain.value = 0; // opened by the first tick that knows the teacher isn't muted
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
    await new Promise((ok, no) => {
      writer.onmessage = ({ data }) => (data.type === 'opened' ? ok() : data.type === 'error' && no(new Error(data.message)));
      writer.postMessage({ type: 'open', name: `${id}.webm` });
    });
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
  recorder.ondataavailable = (e) => e.data.size && writer.postMessage({ type: 'chunk', blob: e.data });
  recorder.onerror = () => {
    r.note = 'Recording stopped early.';
    void stop();
  };
  tab.getVideoTracks()[0].onended = () => void stop(); // the tab was closed
  // Time zero of the video. Not the recorder's "start" event: Chrome sends that with the first saved piece, 2 s later.
  r.startedAt = Date.now();
  recorder.start(2000);
  return { mic: !!mic };
}

function tick(r) {
  if (r.stopping) return;
  const t = Date.now() - r.startedAt;
  // Muted in the meeting = muted in the recording. A meeting page gets 2 s to tell us before the microphone opens.
  const unsure = r.meeting && r.tracker.sceneAt === -Infinity && t < 2000;
  r.gain.gain.value = unsure || r.tracker.scene.muted === true ? 0 : 1;
  r.tracker.tick(t, level(r.micMeter, r.buf), level(r.callMeter, r.buf));
  if (r.outSince !== null && Date.now() - r.outSince > 6000) void stop(); // the meeting ended
  if (t - r.savedAt > 10_000) {
    r.savedAt = t;
    void writeJson(`${r.id}.json`, r.tracker.result(t)).catch(() => {});
  }
}

function scene({ state }, sender) {
  const r = rec;
  if (!r || r.stopping || sender.tab?.id !== r.tabId) return;
  if (state.inCall) {
    r.wasInCall = true;
    r.outSince = null;
    r.tracker.see(Date.now() - r.startedAt, state);
  } else if (r.wasInCall) r.outSince ??= Date.now();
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
    r.writer.terminate();
    stopTracks(r.tab, r.mic);
    void r.audio.close();
    await writeJson(`${r.id}.json`, r.tracker.result(durationMs));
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
    if (user.email !== item.owner) throw new Error(`This class was recorded by ${item.owner}. Sign in with that account to upload it.`);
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
    await removeFiles(item.id);
  } catch (e) {
    await patch({ status: 'failed', error: e.message });
  } finally {
    uploading.delete(item.id);
    void send('bg', 'idle').catch(() => {});
  }
}

listen('rec', {
  start,
  stop,
  scene,
  upload: (m) => void upload(m), // carries on in the background; progress goes to the background page
  remove: ({ id }) => removeFiles(id),
  blobUrl: async ({ id }) => {
    const { blob } = await makeSeekable(await readFile(`${id}.webm`));
    const url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 30 * 60_000);
    return url;
  },
  busy: () => !!rec || uploading.size > 0,
  status: () =>
    rec && {
      id: rec.id,
      ms: Date.now() - rec.startedAt,
      time: clock(Date.now() - rec.startedAt),
      live: rec.tracker.live,
      people: rec.tracker.people.size,
      mic: !!rec.mic,
      muted: rec.tracker.scene.muted === true,
      stopping: !!rec.stopping,
    },
});
