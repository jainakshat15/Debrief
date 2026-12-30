/**
 * Chrome's recorder writes WebM files without a length or an index, so players can't jump around in them. This reads
 * through a finished recording and writes a new beginning with both. The video itself is not touched.
 */
const ID = {
  segment: 0x18538067,
  info: 0x1549a966,
  tracks: 0x1654ae6b,
  cluster: 0x1f43b675,
  timecode: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackType: 0x83,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
};

/** Reads small pieces of a large file through a moving window. */
class Reader {
  constructor(blob, size = 4 * 1024 * 1024) {
    this.blob = blob;
    this.size = size;
    this.from = 0;
    this.bytes = new Uint8Array(0);
  }
  async at(pos, len) {
    if (pos < this.from || pos + len > this.from + this.bytes.length) {
      this.from = pos;
      this.bytes = new Uint8Array(await this.blob.slice(pos, pos + Math.max(len, this.size)).arrayBuffer());
    }
    return this.bytes.subarray(pos - this.from, pos - this.from + len);
  }
}

/** Element id, size (null = unknown) and where its content starts; null at the end of the file. */
async function element(r, pos) {
  const b = await r.at(pos, 12);
  if (b.length < 2) return null;
  const idLen = Math.clz32(b[0]) - 23;
  if (idLen > 4) return null;
  let id = 0;
  for (let i = 0; i < idLen; i++) id = id * 256 + b[i];
  const first = b[idLen];
  if (!first) return null; // sizes over 7 bytes long start with 0x01; 0 is damage
  const sizeLen = Math.clz32(first) - 23;
  if (b.length < idLen + sizeLen) return null;
  let size = first & (0xff >> sizeLen);
  let unknown = size === 0xff >> sizeLen;
  for (let i = 1; i < sizeLen; i++) {
    const v = b[idLen + i];
    unknown &&= v === 0xff;
    size = size * 256 + v;
  }
  return { id, size: unknown ? null : size, start: pos + idLen + sizeLen };
}

const uint = (b) => b.reduce((n, v) => n * 256 + v, 0);

function idBytes(id) {
  const out = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256);
  return out;
}
/** Always 8 bytes, so sizes can be worked out before positions are known. */
function sizeBytes(n) {
  const out = new Array(8).fill(0);
  for (let i = 7, v = n; i > 0; i--, v = Math.floor(v / 256)) out[i] = v % 256;
  out[0] = 1;
  return out;
}
function uint8(n) {
  return sizeBytes(n).with(0, 0);
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const el = (id, ...content) => {
  const body = join(content);
  return join([idBytes(id), sizeBytes(body.length), body]);
};
const float = (n) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, n);
  return b;
};

/** @returns {Promise<{ blob: Blob, durationMs: number }>} the same video, seekable; unchanged when it can't be read. */
export async function makeSeekable(file, type = 'video/webm') {
  const same = { blob: file.slice(0, file.size, type), durationMs: 0 };
  const r = new Reader(file);
  const head = await element(r, 0);
  if (!head || head.size === null) return same;
  const ebmlEnd = head.start + head.size;
  const segment = await element(r, ebmlEnd);
  if (segment?.id !== ID.segment) return same;

  let pos = segment.start;
  let info = null;
  let tracks = null;
  let videoTrack = 1;
  let scale = 1_000_000;
  // Header parts before the first cluster.
  let e;
  while ((e = await element(r, pos)) && e.id !== ID.cluster) {
    if (e.size === null) return same;
    const content = (await r.at(e.start, e.size)).slice();
    if (e.id === ID.info) info = content;
    if (e.id === ID.tracks) tracks = content;
    pos = e.start + e.size;
  }
  if (!e || !info || !tracks) return same;

  const infoParts = [];
  for (const c of await children(info)) {
    if (c.id === ID.timecodeScale) scale = uint(c.body);
    if (c.id !== ID.duration) infoParts.push(el(c.id, c.body));
  }
  for (const t of await children(tracks)) {
    if (t.id !== ID.trackEntry) continue;
    const parts = await children(t.body);
    const kind = parts.find((p) => p.id === ID.trackType);
    const number = parts.find((p) => p.id === ID.trackNumber);
    if (kind && number && uint(kind.body) === 1) videoTrack = uint(number.body);
  }

  // Walk the clusters: remember the first key frame of each, and the last moment.
  const firstCluster = pos;
  const cues = [];
  let cluster = 0;
  let clusterAt = 0;
  let cued = false;
  let last = 0;
  let end = pos;
  while ((e = await element(r, pos))) {
    if (e.id === ID.cluster) {
      cluster = pos;
      cued = false;
      pos = e.start;
      continue;
    }
    if (e.size === null || e.start + e.size > file.size) break;
    if (e.id === ID.timecode) clusterAt = uint(await r.at(e.start, e.size));
    else if (e.id === ID.simpleBlock) {
      const b = await r.at(e.start, 4);
      const track = b[0] & 0x7f;
      const at = clusterAt + ((((b[1] << 8) | b[2]) << 16) >> 16);
      last = Math.max(last, at);
      if (track === videoTrack && !cued && b[3] & 0x80) {
        cues.push({ at, cluster });
        cued = true;
      }
    } else if (e.id === ID.blockGroup) {
      const inner = await element(r, e.start);
      if (inner?.id === ID.block) {
        const b = await r.at(inner.start, 3);
        last = Math.max(last, clusterAt + ((((b[1] << 8) | b[2]) << 16) >> 16));
      }
    }
    pos = e.start + e.size;
    end = pos;
  }
  if (!cues.length) return same;

  const durationTicks = last;
  const infoEl = el(ID.info, ...infoParts, el(ID.duration, float(durationTicks)));
  const tracksEl = el(ID.tracks, tracks);
  const seek = (id, at) => el(0x4dbb, el(0x53ab, idBytes(id)), el(0x53ac, uint8(at)));
  const cuesEl = (shift) =>
    el(
      0x1c53bb6b,
      ...cues.map((c) =>
        el(0xbb, el(0xb3, uint8(c.at)), el(0xb7, el(0xf7, [videoTrack]), el(0xf1, uint8(c.cluster - firstCluster + shift)))),
      ),
    );
  const seekHead = (a, b, c) => el(0x114d9b74, seek(ID.info, a), seek(ID.tracks, b), seek(0x1c53bb6b, c));
  const s = seekHead(0, 0, 0).length;
  const headLen = s + infoEl.length + tracksEl.length + cuesEl(0).length;
  const bodyLen = headLen + (end - firstCluster);
  const start = join([
    idBytes(ID.segment),
    sizeBytes(bodyLen),
    seekHead(s, s + infoEl.length, s + infoEl.length + tracksEl.length),
    infoEl,
    tracksEl,
    cuesEl(headLen),
  ]);
  return {
    blob: new Blob([file.slice(0, ebmlEnd), start, file.slice(firstCluster, end)], { type }),
    durationMs: (last * scale) / 1_000_000,
  };
}

async function children(bytes) {
  const r = new Reader(new Blob([bytes]));
  const out = [];
  let pos = 0;
  let e;
  while (pos < bytes.length && (e = await element(r, pos)) && e.size !== null) {
    out.push({ id: e.id, body: bytes.slice(e.start, e.start + e.size) });
    pos = e.start + e.size;
  }
  return out;
}
