import 'server-only';
import { eq } from 'drizzle-orm';
import { driveConnections } from '@/db/schema';
import { audit } from '@/lib/audit';
import { decryptSecret, encryptSecret, readState, signState } from '@/lib/crypto';
import { getDb } from '@/lib/db';
import {
  DriveAuthError,
  createFolder,
  driveAuthUrl,
  driveConfigured,
  exchangeCode,
  getFile,
  listFolders,
  refreshAccess,
  revokeAccess,
  DRIVE_SCOPE,
  FOLDER_MIME,
} from '@/lib/drive';
import { AppError, isAppError } from '@/lib/errors';
import { logger } from '@/lib/logger';

/** The teacher's Google Drive connection: connect, pick or create the folder, and a fresh access token when needed. */
export type DriveConnection = typeof driveConnections.$inferSelect;

export const DEFAULT_FOLDER_NAME = 'Debrief Classes';
const TOKEN_KEY = 'drive-token';
const STATE_KEY = 'drive-oauth-state';

export interface DriveStatus {
  /** The server has a Google client. */
  configured: boolean;
  connected: boolean;
  /** Was connected, but Google no longer accepts it. */
  needsReconnect: boolean;
  email: string | null;
  folder: { id: string; name: string } | null;
}

export async function driveConnectionOf(userId: string): Promise<DriveConnection | null> {
  const [row] = await getDb().select().from(driveConnections).where(eq(driveConnections.userId, userId)).limit(1);
  return row ?? null;
}

export async function driveStatus(userId: string): Promise<DriveStatus> {
  const c = await driveConnectionOf(userId);
  return {
    configured: driveConfigured(),
    connected: driveConfigured() && c?.status === 'active',
    needsReconnect: c?.status === 'revoked',
    email: c?.googleEmail ?? null,
    folder: c?.folderId ? { id: c.folderId, name: c.folderName ?? DEFAULT_FOLDER_NAME } : null,
  };
}

/** Where to send the teacher to give access, or to choose a folder with Google's chooser. */
export async function driveConnectUrl(userId: string, mode: 'connect' | 'pick'): Promise<string> {
  const c = mode === 'pick' ? await driveConnectionOf(userId) : null;
  return driveAuthUrl({
    state: signState({ userId, mode }, STATE_KEY),
    pick: mode === 'pick',
    loginHint: c?.googleEmail ?? null,
  });
}

export type DriveCallbackResult = 'connected' | 'folder' | 'denied' | 'no_access' | 'other_account' | 'expired' | 'error';

/** Finishes Google's redirect. Never throws: the result is shown on the class recorder page. */
export async function finishDriveCallback(
  userId: string,
  q: { code?: string; state?: string; error?: string; picked_file_ids?: string },
): Promise<DriveCallbackResult> {
  const state = q.state ? readState(q.state, STATE_KEY) : null;
  // The state names the person who started: a link made for one account can't connect a Drive to another.
  if (!state || state.userId !== userId) return 'expired';
  if (q.error || !q.code) return 'denied';
  try {
    if (state.mode === 'pick') {
      const folderId = q.picked_file_ids?.split(',')[0];
      if (!folderId) return 'denied';
      await exchangeCode(q.code); // completes the grant for the picked folder
      try {
        await chooseFolder(userId, folderId);
      } catch (error) {
        if (isAppError(error) && error.code === 'NOT_FOUND') return 'other_account';
        throw error;
      }
      return 'folder';
    }
    const tokens = await exchangeCode(q.code);
    // Google lets people untick the Drive permission on its page.
    if (!tokens.scope.split(' ').includes(DRIVE_SCOPE) || !tokens.refreshToken) return 'no_access';
    const before = await driveConnectionOf(userId);
    const sameAccount = before?.googleEmail === tokens.email;
    const values = {
      googleEmail: tokens.email,
      refreshTokenEnc: encryptSecret(tokens.refreshToken, TOKEN_KEY),
      accessTokenEnc: encryptSecret(tokens.accessToken, TOKEN_KEY),
      accessTokenExpiresAt: tokens.expiresAt,
      status: 'active' as const,
      ...(sameAccount ? {} : { folderId: null, folderName: null }),
    };
    await getDb()
      .insert(driveConnections)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: driveConnections.userId, set: values });
    await ensureFolder(userId);
    await audit({ userId }, 'drive.connected', { type: 'user', id: userId });
    return 'connected';
  } catch (error) {
    logger.warn({ userId, err: isAppError(error) ? error.message : String(error) }, 'drive: callback failed');
    return 'error';
  }
}

/** A valid access token for the person's Drive. Marks the connection `revoked` when Google refuses it. */
export async function driveToken(userId: string): Promise<string> {
  const c = await driveConnectionOf(userId);
  if (!c) throw new AppError('CONFLICT', { message: 'Connect your Google Drive first.', retryable: false });
  if (c.status === 'revoked') throw new DriveAuthError();
  if (c.accessTokenEnc && c.accessTokenExpiresAt && c.accessTokenExpiresAt.getTime() - Date.now() > 60_000) {
    const token = decryptSecret(c.accessTokenEnc, TOKEN_KEY);
    if (token) return token;
  }
  try {
    const refreshToken = decryptSecret(c.refreshTokenEnc, TOKEN_KEY);
    if (!refreshToken) throw new DriveAuthError();
    const t = await refreshAccess(refreshToken);
    await getDb()
      .update(driveConnections)
      .set({ accessTokenEnc: encryptSecret(t.accessToken, TOKEN_KEY), accessTokenExpiresAt: t.expiresAt })
      .where(eq(driveConnections.userId, userId));
    return t.accessToken;
  } catch (error) {
    if (error instanceof DriveAuthError) await markRevoked(userId);
    throw error;
  }
}

async function markRevoked(userId: string) {
  await getDb().update(driveConnections).set({ status: 'revoked' }).where(eq(driveConnections.userId, userId));
}

/** Runs `fn` with a token; one retry with a fresh token when Google says the cached one is no longer valid. */
export async function withDrive<T>(userId: string, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await driveToken(userId));
  } catch (error) {
    if (!(error instanceof DriveAuthError)) throw error;
    await getDb().update(driveConnections).set({ accessTokenExpiresAt: null }).where(eq(driveConnections.userId, userId));
    return fn(await driveToken(userId));
  }
}

async function saveFolder(userId: string, folder: { id: string; name: string }) {
  await getDb()
    .update(driveConnections)
    .set({ folderId: folder.id, folderName: folder.name })
    .where(eq(driveConnections.userId, userId));
  return folder;
}

/** The folder recordings go to; makes "Debrief Classes" when there is none or it was deleted in Drive. */
export async function ensureFolder(userId: string): Promise<{ id: string; name: string }> {
  const c = await driveConnectionOf(userId);
  return withDrive(userId, async (token) => {
    if (c?.folderId) {
      try {
        const f = await getFile(token, c.folderId);
        if (!f.trashed) return f.name === c.folderName ? { id: f.id, name: f.name } : saveFolder(userId, { id: f.id, name: f.name });
      } catch (error) {
        if (!(isAppError(error) && error.code === 'NOT_FOUND')) throw error;
      }
    }
    const existing = (await listFolders(token)).find((f) => f.name === DEFAULT_FOLDER_NAME);
    const folder = existing ?? (await createFolder(token, DEFAULT_FOLDER_NAME));
    return saveFolder(userId, { id: folder.id, name: folder.name });
  });
}

export async function newFolder(userId: string, name: string) {
  const f = await withDrive(userId, (token) => createFolder(token, name));
  return saveFolder(userId, { id: f.id, name: f.name });
}

export async function chooseFolder(userId: string, folderId: string) {
  const f = await withDrive(userId, (token) => getFile(token, folderId));
  if (f.mimeType !== FOLDER_MIME || f.trashed || f.capabilities?.canAddChildren === false) {
    throw new AppError('VALIDATION', {
      message: 'You can’t save files in that folder. Pick another one.',
      fieldErrors: { folderId: ['You can’t save files in that folder. Pick another one.'] },
    });
  }
  return saveFolder(userId, { id: f.id, name: f.name });
}

export async function foldersOf(userId: string) {
  return withDrive(userId, listFolders);
}

/** Forgets the connection. Files stay in the teacher's Drive; Debrief can no longer play them until it's connected again. */
export async function disconnectDrive(userId: string): Promise<void> {
  const c = await driveConnectionOf(userId);
  if (!c) return;
  const refreshToken = decryptSecret(c.refreshTokenEnc, TOKEN_KEY);
  if (refreshToken && driveConfigured()) await revokeAccess(refreshToken);
  await getDb().delete(driveConnections).where(eq(driveConnections.userId, userId));
  await audit({ userId }, 'drive.disconnected', { type: 'user', id: userId });
}
