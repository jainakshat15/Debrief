'use client';

import { requestSubmissionUploadAction } from '../../actions';

/**
 * Client upload flow for a submission file: ask the server for a presigned URL (assignment limits are checked
 * there), PUT the bytes with progress, then confirm the upload so the file becomes `ready`.
 */
export type UploadResult = { ok: true; fileId: string } | { ok: false; message: string };

function putWithProgress(
  url: string,
  method: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (pct: number) => void,
): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress((e.loaded / e.total) * 100);
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(file);
  });
}

export async function uploadSubmissionFile(
  assignmentId: string,
  file: File,
  onProgress: (pct: number) => void,
): Promise<UploadResult> {
  let res: Awaited<ReturnType<typeof requestSubmissionUploadAction>>;
  try {
    res = await requestSubmissionUploadAction({
      assignmentId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
  } catch {
    return { ok: false, message: "We couldn't reach the server. Check your connection and try again." };
  }
  if (!res.ok) {
    const fieldMessage = res.error.fieldErrors?.file?.[0];
    return { ok: false, message: fieldMessage ?? res.error.message };
  }
  const { fileId, uploadUrl, method, headers } = res.data;
  const put = await putWithProgress(uploadUrl, method, headers, file, onProgress);
  if (!put) return { ok: false, message: 'The upload didn’t finish. Try again.' };
  try {
    const confirm = await fetch(`/api/files/${fileId}`, { method: 'PATCH' });
    const body: unknown = await confirm.json().catch(() => null);
    if (!confirm.ok) {
      const message =
        body && typeof body === 'object' && 'error' in body && body.error && typeof body.error === 'object' && 'message' in body.error
          ? String(body.error.message)
          : 'We couldn’t confirm the upload. Try again.';
      return { ok: false, message };
    }
  } catch {
    return { ok: false, message: 'We couldn’t confirm the upload. Try again.' };
  }
  return { ok: true, fileId };
}
