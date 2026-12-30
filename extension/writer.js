// Worker: writes the video to disk as it arrives (a crash loses seconds, not the class) and keeps a steady 200 ms tick.
let file;
let at = 0;
let queue = Promise.resolve();
const steps = {
  async open({ name, tick }) {
    const dir = await navigator.storage.getDirectory();
    file = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
    file.truncate(0);
    postMessage({ type: 'opened' });
    if (tick) setInterval(() => postMessage({ type: 'tick' }), 200);
  },
  async chunk({ blob }) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const written = file.write(bytes, { at });
    if (written < bytes.length) throw new Error('Your computer is out of space.');
    at += written;
    file.flush();
  },
  async close() {
    file.flush();
    file.close();
    postMessage({ type: 'closed', size: at });
  },
};
onmessage = ({ data }) => {
  queue = queue.then(() => steps[data.type](data)).catch((e) => postMessage({ type: 'error', message: e.message }));
};
