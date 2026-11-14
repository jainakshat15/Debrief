import 'server-only';
import { eq } from 'drizzle-orm';
import { files, type FilePurpose } from '@/db/schema';
import { getDb, type Db } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { notFound, validation } from '@/lib/errors';
import { newId } from '@/lib/ids';
import { logger } from '@/lib/logger';
import { buildStorageKey, sanitizeFilename } from './keys';
import { getStorage } from './provider';

/**
 * The `files` table service: every user upload gets a row (owner, org, size, mime, purpose).
 * Flow: `createFileRecord` (row `pending` + presigned PUT URL) → browser uploads → `markFileReady`.
 * Permission checks (who may read/delete a file) belong to the caller (route / feature service).
 */
export type FileRow = typeof files.$inferSelect;

const DOCUMENT_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/rtf',
  'application/zip',
  'application/x-zip-compressed',
  'application/json',
  'text/plain',
  'text/csv',
  'text/markdown',
];
const DOCUMENT_PREFIX = [
  'application/vnd.openxmlformats-officedocument.',
  'application/vnd.oasis.opendocument.',
];
const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MEDIA_PREFIX = ['video/', 'audio/'];

function normaliseMime(mime: string): string {
  return mime.split(';')[0]?.trim().toLowerCase() ?? '';
}

function isDocument(mime: string): boolean {
  return DOCUMENT_MIME.includes(mime) || DOCUMENT_PREFIX.some((p) => mime.startsWith(p));
}
const isImage = (mime: string) => IMAGE_MIME.includes(mime);
const isMedia = (mime: string) => MEDIA_PREFIX.some((p) => mime.startsWith(p));

const ALLOWED: Record<FilePurpose, (mime: string) => boolean> = {
  recording: isMedia,
  submission: (m) => isDocument(m) || isImage(m),
  assignment: (m) => isDocument(m) || isImage(m),
  content: (m) => isDocument(m) || isImage(m) || isMedia(m),
  plan: (m) => isDocument(m) || isImage(m),
  other: (m) => isDocument(m) || isImage(m),
  avatar: isImage,
  logo: isImage,
  import: (m) =>
    [
      'text/csv',
      'text/plain',
      'application/pdf',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ].includes(m),
};

export function isMimeAllowed(purpose: FilePurpose, mimeType: string): boolean {
  return ALLOWED[purpose](normaliseMime(mimeType));
}

/** Throws VALIDATION (`fieldErrors.file`) when the upload is not allowed. */
export function validateUpload({
  purpose,
  mimeType,
  sizeBytes,
  filename,
}: {
  purpose: FilePurpose;
  mimeType: string;
  sizeBytes: number;
  filename: string;
}): void {
  const max = getEnv().storage.maxUploadBytes;
  const errors: string[] = [];
  if (!filename.trim()) errors.push('The file needs a name.');
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0) errors.push('The file is empty.');
  else if (sizeBytes > max) errors.push(`The file is too large (max ${Math.floor(max / (1024 * 1024))} MB).`);
  if (!isMimeAllowed(purpose, mimeType)) errors.push("This type of file can't be uploaded here.");
  if (errors.length) throw validation({ file: errors });
}

export interface CreateFileInput {
  orgId: string | null;
  ownerId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  purpose: FilePurpose;
  /** Feature that owns the file (used by access checks and gating). */
  feature?: string | null;
  db?: Db;
}

export interface CreatedFile {
  file: FileRow;
  uploadUrl: string;
  uploadMethod: 'PUT';
  uploadHeaders: Record<string, string>;
  expiresAt: Date;
}

/** Inserts a `pending` file row and returns a presigned upload URL for it. */
export async function createFileRecord(input: CreateFileInput): Promise<CreatedFile> {
  validateUpload(input);
  const env = getEnv();
  const storage = getStorage();
  const id = newId('fil');
  const filename = sanitizeFilename(input.filename);
  const mimeType = normaliseMime(input.mimeType);
  const storageKey = buildStorageKey({ orgId: input.orgId, purpose: input.purpose, fileId: id, filename });
  const upload = await storage.signedUploadUrl({
    key: storageKey,
    contentType: mimeType,
    sizeBytes: input.sizeBytes,
  });
  const db = input.db ?? getDb();
  const [file] = await db
    .insert(files)
    .values({
      id,
      orgId: input.orgId,
      ownerId: input.ownerId,
      provider: env.storage.provider,
      storageKey,
      filename,
      mimeType,
      sizeBytes: input.sizeBytes,
      purpose: input.purpose,
      status: 'pending',
      feature: input.feature ?? null,
    })
    .returning();
  if (!file) throw new Error('createFileRecord: insert returned no row');
  return {
    file,
    uploadUrl: upload.url,
    uploadMethod: upload.method,
    uploadHeaders: upload.headers,
    expiresAt: upload.expiresAt,
  };
}

export async function getFileRow(
  fileId: string,
  { db = getDb() }: { db?: Db } = {},
): Promise<FileRow | null> {
  const [row] = await db.select().from(files).where(eq(files.id, fileId)).limit(1);
  return row ?? null;
}

/** Confirms the upload landed (HEAD) and marks the row `ready` with the stored size. */
export async function markFileReady(fileId: string, { db = getDb() }: { db?: Db } = {}): Promise<FileRow> {
  const row = await getFileRow(fileId, { db });
  if (!row || row.status === 'deleted') throw notFound('File');
  if (row.status === 'ready') return row;
  const storage = getStorage();
  const info = await storage.head(row.storageKey);
  if (!info) throw validation({ file: ["We couldn't find the uploaded file. Please upload it again."] });
  if (info.sizeBytes > getEnv().storage.maxUploadBytes) {
    await storage.delete(row.storageKey);
    throw validation({ file: ['The file is too large.'] });
  }
  const [updated] = await db
    .update(files)
    .set({ status: 'ready', sizeBytes: info.sizeBytes })
    .where(eq(files.id, fileId))
    .returning();
  if (!updated) throw notFound('File');
  return updated;
}

/** Deletes the stored object and marks the row `deleted` (the row is kept for audit). */
export async function softDeleteFile(fileId: string, { db = getDb() }: { db?: Db } = {}): Promise<void> {
  const row = await getFileRow(fileId, { db });
  if (!row || row.status === 'deleted') return;
  try {
    await getStorage().delete(row.storageKey);
  } catch (error) {
    logger.error({ fileId, err: error }, 'storage: delete failed; row left unchanged');
    throw error;
  }
  await db.update(files).set({ status: 'deleted', deletedAt: new Date() }).where(eq(files.id, fileId));
}
