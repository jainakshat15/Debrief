'use client';

import { z } from 'zod';

const envelope = <T extends z.ZodType>(data: T) =>
  z.union([
    z.object({ ok: z.literal(true), data }),
    z.object({ ok: z.literal(false), error: z.object({ message: z.string() }) }),
  ]);

const uploadUrl = envelope(
  z.object({
    fileId: z.string(),
    uploadUrl: z.string(),
    method: z.string(),
    headers: z.record(z.string(), z.string()),
  }),
);
const confirmed = envelope(z.object({ fileId: z.string() }));

/** Uploads one attachment through the platform file API (presigned PUT, then confirm). Returns the file id. */
export async function uploadAttachment(file: File, orgId: string, onProgress?: (pct: number) => void): Promise<string> {
  const res = await fetch('/api/files/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      orgId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      purpose: 'other',
      feature: 'messaging',
    }),
  });
  const step1 = uploadUrl.safeParse(await res.json().catch(() => null));
  if (!step1.success) throw new Error("Couldn't start the upload. Try again.");
  if (!step1.data.ok) throw new Error(step1.data.error.message);
  const { fileId, uploadUrl: url, method, headers } = step1.data.data;
  onProgress?.(10);
  const put = await fetch(url, { method, headers, body: file });
  if (!put.ok) throw new Error(`Couldn't upload ${file.name}. Try again.`);
  onProgress?.(90);
  const done = confirmed.safeParse(await (await fetch(`/api/files/${fileId}`, { method: 'PATCH' })).json().catch(() => null));
  if (!done.success || !done.data.ok) throw new Error(`Couldn't finish uploading ${file.name}.`);
  onProgress?.(100);
  return fileId;
}
