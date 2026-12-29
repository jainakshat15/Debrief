import 'server-only';
import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/errors';

/**
 * Google Drive over plain HTTP: OAuth (authorization code + refresh token), folders, resumable uploads and reads.
 * Scope `drive.file`: only files this app created and folders the teacher picked. Everything here is stateless; the
 * stored connection lives in the recording feature (`server/drive.ts`).
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,size,trashed,appProperties,capabilities(canAddChildren)';

/** Google refused the stored access: the teacher has to connect again. */
export class DriveAuthError extends AppError {
  constructor() {
    super('CONFLICT', { message: 'Google Drive needs to be connected again.', retryable: false });
  }
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  trashed?: boolean;
  appProperties?: Record<string, string>;
  capabilities?: { canAddChildren?: boolean };
}

export interface DriveTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
  scope: string;
  email: string | null;
}

function config() {
  const { drive } = getEnv();
  if (!drive) {
    throw new AppError('CONFLICT', { message: 'Google Drive isn’t set up on this server yet.', retryable: false });
  }
  return drive;
}

export function driveConfigured(): boolean {
  return getEnv().drive !== null;
}

export function driveRedirectUri(): string {
  return `${getEnv().appUrl}/api/drive/callback`;
}

/** Google's permission page. `pick` shows Google's own folder chooser instead (its response has `picked_file_ids`). */
export function driveAuthUrl(input: { state: string; pick?: boolean; loginHint?: string | null }): string {
  const c = config();
  const url = new URL(`${c.oauthBaseUrl || 'https://accounts.google.com'}/o/oauth2/v2/auth`);
  const q: Record<string, string> = {
    client_id: c.clientId,
    redirect_uri: driveRedirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    // The folder chooser allows no scope besides drive.file.
    scope: input.pick ? DRIVE_SCOPE : `openid email ${DRIVE_SCOPE}`,
    state: input.state,
    ...(input.loginHint ? { login_hint: input.loginHint } : {}),
    ...(input.pick ? { trigger_onepick: 'true', allow_folder_selection: 'true', mimetypes: FOLDER_MIME } : {}),
  };
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
  return url.toString();
}

async function tokenRequest(params: Record<string, string>): Promise<DriveTokens> {
  const c = config();
  const res = await fetch(`${c.oauthBaseUrl || 'https://oauth2.googleapis.com'}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    id_token?: string;
    error?: string;
  };
  if (!res.ok || !body.access_token) {
    if (body.error === 'invalid_grant') throw new DriveAuthError();
    throw driveError(res.status, body.error ?? 'token');
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000),
    scope: body.scope ?? '',
    email: emailFromIdToken(body.id_token),
  };
}

/** The id token comes straight from Google over TLS, so its payload can be read without checking the signature. */
function emailFromIdToken(token: string | undefined): string | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const email = (JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { email?: unknown }).email;
    return typeof email === 'string' ? email : null;
  } catch {
    return null;
  }
}

export function exchangeCode(code: string): Promise<DriveTokens> {
  return tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: driveRedirectUri() });
}

export function refreshAccess(refreshToken: string): Promise<DriveTokens> {
  return tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
}

/** Tells Google to forget our access (best effort). */
export async function revokeAccess(refreshToken: string): Promise<void> {
  const c = config();
  await fetch(`${c.oauthBaseUrl || 'https://oauth2.googleapis.com'}/revoke`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: refreshToken }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

function driveError(status: number, detail: string): AppError {
  if (status === 401) return new DriveAuthError();
  if (/storageQuotaExceeded/.test(detail)) {
    return new AppError('CONFLICT', { message: 'Your Google Drive is full. Free some space and try again.', retryable: false });
  }
  if (status === 404) return new AppError('NOT_FOUND', { message: 'This is no longer in Google Drive.', retryable: false });
  return new AppError('EXTERNAL_SERVICE', {
    provider: 'google',
    message: 'Google Drive didn’t answer as expected. Try again in a moment.',
    retryable: status === 429 || status >= 500,
    cause: new Error(`drive ${status}: ${detail.slice(0, 300)}`),
  });
}

async function call(token: string, path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  const res = await fetch(`${config().apiBaseUrl}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw driveError(res.status, await res.text().catch(() => ''));
  return res;
}

const jsonBody = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export async function getFile(token: string, id: string): Promise<DriveFile> {
  const res = await call(token, `/drive/v3/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=${encodeURIComponent(FILE_FIELDS)}`);
  return (await res.json()) as DriveFile;
}

export async function createFolder(token: string, name: string): Promise<DriveFile> {
  const res = await call(token, `/drive/v3/files?fields=${encodeURIComponent(FILE_FIELDS)}`, {
    method: 'POST',
    ...jsonBody({ name, mimeType: FOLDER_MIME }),
  });
  return (await res.json()) as DriveFile;
}

/** Folders this app can see: the ones it made and the ones the teacher picked. */
export async function listFolders(token: string): Promise<{ id: string; name: string }[]> {
  const q = encodeURIComponent(`mimeType='${FOLDER_MIME}' and trashed=false`);
  const res = await call(token, `/drive/v3/files?q=${q}&orderBy=name&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)`);
  return ((await res.json()) as { files?: { id: string; name: string }[] }).files ?? [];
}

/**
 * Starts a resumable upload and returns its session link. Whoever has the link can send the bytes (and nothing else),
 * so the class recorder uploads straight to Google without ever seeing the teacher's token.
 */
export async function startUpload(
  token: string,
  input: { name: string; folderId: string; mimeType: string; sizeBytes: number; appProperties: Record<string, string> },
): Promise<string> {
  const init = jsonBody({ name: input.name, parents: [input.folderId], appProperties: input.appProperties });
  const res = await call(token, '/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id', {
    method: 'POST',
    body: init.body,
    headers: {
      ...(init.headers as Record<string, string>),
      'x-upload-content-type': input.mimeType,
      'x-upload-content-length': String(input.sizeBytes),
    },
  });
  const location = res.headers.get('location');
  if (!location) throw driveError(502, 'no upload session');
  return location;
}

/** A small text file (who spoke when) next to the video. */
export async function createTextFile(
  token: string,
  input: { name: string; folderId: string; mimeType: string; content: string },
): Promise<void> {
  const boundary = 'debrief-part-boundary';
  const meta = JSON.stringify({ name: input.name, parents: [input.folderId] });
  await call(token, '/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', {
    method: 'POST',
    headers: { 'content-type': `multipart/related; boundary=${boundary}` },
    body: [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
      `--${boundary}\r\nContent-Type: ${input.mimeType}; charset=UTF-8\r\n\r\n${input.content}\r\n--${boundary}--`,
    ].join(''),
  });
}

/** Bytes `start..end` (inclusive) of a file. */
export function readRange(token: string, id: string, start: number, end: number, signal?: AbortSignal): Promise<Response> {
  return call(token, `/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true&acknowledgeAbuse=false`, {
    headers: { range: `bytes=${start}-${end}` },
    ...(signal ? { signal } : {}),
  });
}
