import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { z } from 'zod';
import { forbidden, notFound, validation } from '@/lib/errors';
import type {
  ObjectInfo,
  SignedDownloadInput,
  SignedUpload,
  SignedUploadInput,
  StorageBody,
  StorageProvider,
  StoredObject,
} from './types';

/**
 * Development/test storage on the local disk (refused in production by env validation).
 * Signed URLs point at the app: `/api/files/local/<base64url key>?op=get|put&exp=<unix>&sig=<hmac>…`, served by the
 * route handler with `verifyLocalSignature` + `readLocalObject` / `writeLocalObject`.
 */

export interface LocalFsConfig {
  dir: string;
  /** App secret; a signing key is derived from it. */
  secret: string;
  appUrl: string;
}

const META_SUFFIX = '.meta.json';
const metaSchema = z.object({
  contentType: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative(),
});

function signingKey(secret: string): Buffer {
  return createHmac('sha256', secret).update('debrief:local-fs-signing:v1').digest();
}

export const b64url = {
  encode: (s: string) => Buffer.from(s, 'utf8').toString('base64url'),
  decode: (s: string) => Buffer.from(s, 'base64url').toString('utf8'),
};

/** Resolves `key` inside `dir`, rejecting anything that could escape it. */
export function resolveLocalPath(dir: string, key: string): string {
  if (!key || key.length > 1024 || key.includes('\0') || key.includes('\\') || key.startsWith('/')) {
    throw forbidden('Invalid file path.');
  }
  const segments = key.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..' || /^[a-zA-Z]:$/.test(s))) {
    throw forbidden('Invalid file path.');
  }
  const root = path.resolve(dir);
  const full = path.resolve(root, ...segments);
  if (!full.startsWith(root + path.sep)) throw forbidden('Invalid file path.');
  return full;
}

// ---------------------------------------------------------------- signing

export interface LocalSignedParams {
  op: 'get' | 'put';
  key: string;
  /** Unix seconds. */
  exp: number;
  contentType?: string;
  maxBytes?: number;
  filename?: string;
  disposition?: 'inline' | 'attachment';
}

function canonical(p: LocalSignedParams): string {
  return [
    p.op,
    p.key,
    String(p.exp),
    p.contentType ?? '',
    p.maxBytes ?? '',
    p.filename ?? '',
    p.disposition ?? '',
  ].join('\n');
}

function sign(p: LocalSignedParams, secret: string): string {
  return createHmac('sha256', signingKey(secret)).update(canonical(p)).digest('base64url');
}

export function signLocalUrl(p: LocalSignedParams, config: Pick<LocalFsConfig, 'secret' | 'appUrl'>): string {
  const q = new URLSearchParams({ op: p.op, exp: String(p.exp) });
  if (p.contentType) q.set('ct', p.contentType);
  if (p.maxBytes !== undefined) q.set('max', String(p.maxBytes));
  if (p.filename) q.set('fn', p.filename);
  if (p.disposition) q.set('disp', p.disposition);
  q.set('sig', sign(p, config.secret));
  return `${config.appUrl.replace(/\/+$/, '')}/api/files/local/${b64url.encode(p.key)}?${q.toString()}`;
}

const queryShape = z.object({
  op: z.enum(['get', 'put']),
  exp: z.coerce.number().int().positive(),
  sig: z.string().min(1),
  ct: z.string().optional(),
  max: z.coerce.number().int().nonnegative().optional(),
  fn: z.string().optional(),
  disp: z.enum(['inline', 'attachment']).optional(),
});

/**
 * Verifies a local-fs signed URL. Throws FORBIDDEN when the signature is wrong, the link expired, or the operation
 * doesn't match. Returns the signed parameters.
 */
export function verifyLocalSignature({
  op,
  encodedKey,
  searchParams,
  secret,
  now = new Date(),
}: {
  op: 'get' | 'put';
  encodedKey: string;
  searchParams: URLSearchParams;
  secret: string;
  now?: Date;
}): LocalSignedParams {
  const parsed = queryShape.safeParse(Object.fromEntries(searchParams));
  if (!parsed.success || parsed.data.op !== op) throw forbidden('This link is invalid or has expired.');
  const q = parsed.data;
  let key: string;
  try {
    key = b64url.decode(encodedKey);
  } catch {
    throw forbidden('This link is invalid or has expired.');
  }
  const params: LocalSignedParams = {
    op: q.op,
    key,
    exp: q.exp,
    ...(q.ct !== undefined ? { contentType: q.ct } : {}),
    ...(q.max !== undefined ? { maxBytes: q.max } : {}),
    ...(q.fn !== undefined ? { filename: q.fn } : {}),
    ...(q.disp !== undefined ? { disposition: q.disp } : {}),
  };
  const expected = Buffer.from(sign(params, secret));
  const given = Buffer.from(q.sig);
  if (expected.length !== given.length || !timingSafeEqual(new Uint8Array(expected), new Uint8Array(given))) {
    throw forbidden('This link is invalid or has expired.');
  }
  if (Math.floor(now.getTime() / 1000) > q.exp) throw forbidden('This link is invalid or has expired.');
  return params;
}

// ---------------------------------------------------------------- object IO

function toNodeReadable(body: StorageBody): Readable {
  if (typeof body === 'string') return Readable.from([Buffer.from(body, 'utf8')]);
  if (body instanceof Uint8Array) return Readable.from([body]);
  return Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
}

export async function writeLocalObject(
  dir: string,
  key: string,
  body: StorageBody,
  { contentType, maxBytes }: { contentType: string | null; maxBytes?: number },
): Promise<{ sizeBytes: number }> {
  const full = resolveLocalPath(dir, key);
  await mkdir(path.dirname(full), { recursive: true });
  const tmp = `${full}.uploading-${randomBytes(6).toString('hex')}`;
  let size = 0;
  const source = toNodeReadable(body);
  try {
    await new Promise<void>((resolve, reject) => {
      const out = createWriteStream(tmp);
      source.on('data', (chunk: Buffer | string) => {
        size += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        if (maxBytes !== undefined && size > maxBytes) {
          source.destroy(validation({ file: ['The file is larger than allowed.'] }));
        }
      });
      source.on('error', (err) => {
        out.destroy();
        reject(err);
      });
      out.on('error', reject);
      out.on('finish', () => resolve());
      source.pipe(out);
    });
    await rename(tmp, full);
    await writeFile(`${full}${META_SUFFIX}`, JSON.stringify({ contentType, sizeBytes: size }));
    return { sizeBytes: size };
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

export async function headLocalObject(dir: string, key: string): Promise<ObjectInfo | null> {
  const full = resolveLocalPath(dir, key);
  try {
    const st = await stat(full);
    let contentType: string | null = null;
    try {
      const meta = metaSchema.safeParse(JSON.parse(await readFile(`${full}${META_SUFFIX}`, 'utf8')));
      if (meta.success) contentType = meta.data.contentType;
    } catch {
      // no sidecar
    }
    return { sizeBytes: st.size, contentType };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function readLocalObject(dir: string, key: string): Promise<StoredObject> {
  const info = await headLocalObject(dir, key);
  if (!info) throw notFound('File');
  const full = resolveLocalPath(dir, key);
  const body = Readable.toWeb(createReadStream(full)) as unknown as ReadableStream<Uint8Array>;
  return { ...info, body };
}

export async function deleteLocalObject(dir: string, key: string): Promise<void> {
  const full = resolveLocalPath(dir, key);
  await unlink(full).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
  });
  await unlink(`${full}${META_SUFFIX}`).catch(() => undefined);
}

export class LocalFsStorage implements StorageProvider {
  readonly name = 'local-fs' as const;

  constructor(private readonly config: LocalFsConfig) {}

  async put(key: string, body: StorageBody, options: { contentType: string }) {
    return writeLocalObject(this.config.dir, key, body, { contentType: options.contentType });
  }

  head(key: string) {
    return headLocalObject(this.config.dir, key);
  }

  get(key: string) {
    return readLocalObject(this.config.dir, key);
  }

  delete(key: string) {
    return deleteLocalObject(this.config.dir, key);
  }

  async signedUploadUrl({
    key,
    contentType,
    sizeBytes,
    expiresInSec = 900,
  }: SignedUploadInput): Promise<SignedUpload> {
    resolveLocalPath(this.config.dir, key);
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    return {
      url: signLocalUrl({ op: 'put', key, exp, contentType, maxBytes: sizeBytes }, this.config),
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      expiresAt: new Date(exp * 1000),
    };
  }

  async signedDownloadUrl({
    key,
    filename,
    expiresInSec = 300,
    disposition = 'attachment',
  }: SignedDownloadInput) {
    resolveLocalPath(this.config.dir, key);
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    return signLocalUrl({ op: 'get', key, exp, disposition, ...(filename ? { filename } : {}) }, this.config);
  }
}
