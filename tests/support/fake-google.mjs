import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * A tiny stand-in for Google's sign-in and Drive, enough for the class recorder: OAuth redirects, tokens, folders,
 * resumable uploads and ranged downloads. Used by integration tests and tests/recorder/run.mjs
 * (`GOOGLE_OAUTH_BASE_URL` and `GOOGLE_API_BASE_URL` point at it).
 */
export async function startFakeGoogle(port = 0) {
  const files = new Map();
  const sessions = new Map();
  const state = { files, sessions, refuseRefresh: false, tokens: 0, chunks: 0, dropNextChunk: false, scope: null };
  const add = (f) => {
    const file = { id: `file_${randomUUID().slice(0, 12)}`, trashed: false, capabilities: { canAddChildren: true }, ...f };
    files.set(file.id, file);
    return file;
  };
  state.addFolder = (name) => add({ name, mimeType: 'application/vnd.google-apps.folder' });
  const view = ({ data, ...f }) => ({ ...f, ...(data ? { size: String(data.length) } : {}) });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${server.address().port}`);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const json = (status, data, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    };
    const p = url.pathname;

    if (p === '/o/oauth2/v2/auth') {
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('state', url.searchParams.get('state'));
      back.searchParams.set('code', 'code');
      if (url.searchParams.get('trigger_onepick')) back.searchParams.set('picked_file_ids', state.addFolder('Picked folder').id);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (p === '/token') {
      const q = new URLSearchParams(body.toString());
      if (q.get('grant_type') === 'refresh_token' && state.refuseRefresh) return json(400, { error: 'invalid_grant' });
      const id = Buffer.from(JSON.stringify({ email: 'priya@gmail.example' })).toString('base64url');
      return json(200, {
        access_token: `at_${++state.tokens}`,
        refresh_token: 'refresh',
        expires_in: 3600,
        scope: state.scope ?? 'openid email https://www.googleapis.com/auth/drive.file',
        id_token: `x.${id}.x`,
      });
    }
    if (p === '/revoke') return json(200, {});

    if (p.startsWith('/session/')) {
      const s = sessions.get(p.slice(9));
      if (!s) return json(404, {});
      const [, from, , total] = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(req.headers['content-range']) ?? [];
      if (from !== undefined) {
        if (Number(from) !== s.data.length) return json(400, { error: 'gap' });
        state.chunks++;
        if (state.dropNextChunk) {
          state.dropNextChunk = false;
          return req.socket.destroy();
        }
        s.data = Buffer.concat([s.data, body]);
      }
      if (s.data.length === Number(total)) {
        sessions.delete(p.slice(9));
        return json(200, { id: add({ ...s.meta, mimeType: s.mimeType, data: s.data }).id });
      }
      res.writeHead(308, s.data.length ? { range: `bytes=0-${s.data.length - 1}` } : {});
      return res.end();
    }

    if (!/^Bearer at_/.test(req.headers.authorization ?? '')) return json(401, { error: {} });
    if (p === '/upload/drive/v3/files') {
      if (url.searchParams.get('uploadType') === 'multipart') {
        const parts = body.toString().split('--debrief-part-boundary');
        const [meta, content] = parts.slice(1, 3).map((x) => x.slice(x.indexOf('\r\n\r\n') + 4, -2));
        return json(200, { id: add({ ...JSON.parse(meta), mimeType: 'text/plain', data: Buffer.from(content) }).id });
      }
      const id = randomUUID();
      sessions.set(id, { meta: JSON.parse(body.toString()), mimeType: req.headers['x-upload-content-type'], data: Buffer.alloc(0) });
      return json(200, {}, { location: `${url.origin}/session/${id}` });
    }
    if (p === '/drive/v3/files' && req.method === 'POST') return json(200, view(add(JSON.parse(body.toString()))));
    if (p === '/drive/v3/files') {
      return json(200, { files: [...files.values()].filter((f) => /folder$/.test(f.mimeType) && !f.trashed).map(view) });
    }
    const file = files.get(decodeURIComponent(p.replace('/drive/v3/files/', '')));
    if (!file) return json(404, {});
    if (url.searchParams.get('alt') !== 'media') return json(200, view(file));
    // Like Drive: everything, from a point on, or a piece.
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(req.headers.range) ?? [];
    res.writeHead(a ? 206 : 200, { 'content-type': file.mimeType });
    return res.end(file.data.subarray(Number(a ?? 0), b ? Number(b) + 1 : undefined));
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  return { url: `http://localhost:${server.address().port}`, state, close: () => new Promise((ok) => server.close(ok)) };
}
