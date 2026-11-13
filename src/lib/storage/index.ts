import 'server-only';
import { getEnv } from '@/lib/env';
import { external } from '@/lib/errors';
import { idFor } from '@/lib/ids';
import {
  readLocalObject as readLocal,
  verifyLocalSignature as verifyLocal,
  writeLocalObject as writeLocal,
  type LocalSignedParams,
} from './local-fs';
import { getStorage } from './provider';
import type {
  ObjectInfo,
  SignedDownloadInput,
  SignedUpload,
  SignedUploadInput,
  StorageBody,
  StoredObject,
} from './types';

export { getStorage } from './provider';

/**
 * File storage. S3-compatible in production (AWS S3, Cloudflare R2, MinIO); local disk in development.
 * Every stored object also has a `files` row — use ./files.ts (`createFileRecord`, …) for user uploads.
 */

/** Stores an object. Without `key`, a `misc/<id>` key is generated. */
export async function putObject({
  key,
  body,
  contentType,
}: {
  key?: string;
  body: StorageBody;
  contentType: string;
}): Promise<{ key: string; sizeBytes: number }> {
  const finalKey = key ?? `misc/${idFor('file')}`;
  const { sizeBytes } = await getStorage().put(finalKey, body, { contentType });
  return { key: finalKey, sizeBytes };
}

export function getSignedUploadUrl(input: SignedUploadInput): Promise<SignedUpload> {
  return getStorage().signedUploadUrl(input);
}

export function getSignedDownloadUrl(input: SignedDownloadInput): Promise<string> {
  return getStorage().signedDownloadUrl(input);
}

export function deleteObject(key: string): Promise<void> {
  return getStorage().delete(key);
}

export function getObject(key: string): Promise<StoredObject> {
  return getStorage().get(key);
}

export function headObject(key: string): Promise<ObjectInfo | null> {
  return getStorage().head(key);
}

function localDir(): string {
  const s = getEnv().storage;
  if (s.provider !== 'local-fs') {
    throw external('storage', new Error('local-fs storage is not active'), {
      retryable: false,
      message: 'This link is not available.',
    });
  }
  return s.dir;
}

/** Route helper for `/api/files/local/[key]`: verifies a local signed URL (FORBIDDEN if invalid/expired). */
export function verifyLocalSignature(input: {
  op: 'get' | 'put';
  encodedKey: string;
  searchParams: URLSearchParams;
  now?: Date;
}): LocalSignedParams {
  localDir();
  return verifyLocal({ ...input, secret: getEnv().auth.secret });
}

/** Route helper: reads a local object (NOT_FOUND if missing). */
export function readLocalObject(key: string): Promise<StoredObject> {
  return readLocal(localDir(), key);
}

/** Route helper: writes a local object, enforcing `maxBytes`. */
export function writeLocalObject(
  key: string,
  body: StorageBody,
  options: { contentType: string | null; maxBytes?: number },
): Promise<{ sizeBytes: number }> {
  return writeLocal(localDir(), key, body, options);
}

export { buildStorageKey, contentDisposition, sanitizeFilename } from './keys';
export { resolveLocalPath, signLocalUrl, type LocalSignedParams } from './local-fs';
export {
  createFileRecord,
  getFileRow,
  isMimeAllowed,
  markFileReady,
  softDeleteFile,
  validateUpload,
  type CreateFileInput,
  type CreatedFile,
  type FileRow,
} from './files';
export type {
  ObjectInfo,
  SignedDownloadInput,
  SignedUpload,
  SignedUploadInput,
  StorageBody,
  StorageProvider,
  StoredObject,
} from './types';
export { assertCanManageFile, assertCanReadFile, assertCanUploadTo } from './access';
