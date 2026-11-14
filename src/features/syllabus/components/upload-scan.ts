'use client';

import { z } from 'zod';
import { requestImportUploadAction } from '../actions';

const confirmed = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
]);

/**
 * Uploads a scanned PDF or photo for "Import with AI" (presigned PUT, then confirm). Resolves to the file id, or
 * rejects with an Error whose message is safe to show.
 */
export async function uploadSyllabusScan(file: File, mimeType: string): Promise<string> {
  const slot = await requestImportUploadAction({ filename: file.name, mimeType, sizeBytes: file.size }).catch(
    () => null,
  );
  if (!slot) throw new Error('Couldn’t reach Debrief. Try again.');
  if (!slot.ok) throw new Error(slot.error.fieldErrors?.file?.[0] ?? slot.error.message);
  const { fileId, uploadUrl, method, headers } = slot.data;
  const put = await fetch(uploadUrl, { method, headers, body: file }).catch(() => null);
  if (!put?.ok) throw new Error(`Couldn’t upload ${file.name}. Check your connection and try again.`);
  const res = await fetch(`/api/files/${fileId}`, { method: 'PATCH' }).catch(() => null);
  const done = confirmed.safeParse(await res?.json().catch(() => null));
  if (!done.success) throw new Error(`Couldn’t finish uploading ${file.name}. Try again.`);
  if (!done.data.ok) throw new Error(done.data.error.message);
  return fileId;
}
