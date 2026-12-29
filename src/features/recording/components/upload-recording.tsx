'use client';

import { Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, FileDropzone, Stack, formatBytes, type DropzoneFile } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { attachUploadAction } from '../actions';

interface UploadUrlResponse {
  ok: boolean;
  data?: { fileId: string; uploadUrl: string; method: string; headers: Record<string, string> };
  error?: { message: string };
}

function putWithProgress(
  url: string,
  method: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(file);
  });
}

/**
 * Sends a recording file straight to storage with a presigned URL and confirms it. Returns the file id to attach
 * (`attachUploadAction` for an existing class, `uploadNewClassAction` for a new one). Throws with a plain message.
 */
export async function uploadRecordingFile(orgId: string, file: File, onProgress: (pct: number) => void) {
  const res = await fetch('/api/files/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      orgId,
      filename: file.name,
      mimeType: file.type || 'video/mp4',
      sizeBytes: file.size,
      purpose: 'recording',
      feature: 'recording',
    }),
  });
  const json = (await res.json()) as UploadUrlResponse;
  if (!json.ok || !json.data) throw new Error(json.error?.message ?? 'Could not start the upload.');
  const { fileId, uploadUrl, method, headers } = json.data;
  await putWithProgress(uploadUrl, method, headers, file, onProgress);
  const confirm = await fetch(`/api/files/${fileId}`, { method: 'PATCH' });
  const confirmed = (await confirm.json()) as { ok: boolean; error?: { message: string } };
  if (!confirmed.ok) throw new Error(confirmed.error?.message ?? 'The upload did not finish.');
  return fileId;
}

/**
 * "Upload a recording": video or audio up to the server's limit, sent straight to storage with a presigned URL,
 * then attached to the class (transcription runs in the background).
 */
export function UploadRecording({
  classId,
  orgId,
  maxBytes,
  transcribes,
  onDone,
}: {
  /** The server turns speech into text. */
  transcribes: boolean;
  classId: string;
  orgId: string;
  maxBytes: number;
  onDone?: () => void;
}) {
  const router = useRouter();
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [busy, setBusy] = useState(false);
  const attach = useAction(attachUploadAction, { onError: (e) => toast.error(e.message) });

  const update = (id: string, patch: Partial<DropzoneFile>) =>
    setFiles((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  const start = async () => {
    const item = files[0];
    if (!item?.file) return;
    const file = item.file;
    setBusy(true);
    update(item.id, { status: 'uploading', progress: 0, error: undefined });
    try {
      const fileId = await uploadRecordingFile(orgId, file, (progress) => update(item.id, { progress }));
      const result = await attach.execute({ classId, fileId });
      if (!result.ok) throw new Error(result.error.message);
      update(item.id, { status: 'done', progress: 100 });
      toast.success(transcribes ? 'Recording uploaded. We are transcribing it now.' : 'Recording uploaded.');
      onDone?.();
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Upload failed.';
      update(item.id, { status: 'error', error: message });
      toast.error("Couldn't upload the recording", { description: message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="sm">
      <FileDropzone
        files={files}
        onFilesChange={setFiles}
        accept="video/*,audio/*"
        maxSize={maxBytes}
        maxFiles={1}
        multiple={false}
        title="Drop a video or audio file"
        description={`MP4, MOV, WebM, MP3, M4A or WAV up to ${formatBytes(maxBytes)}.`}
      />
      <div className="flex justify-end">
        <Button
          variant="primary"
          iconLeft={<Upload />}
          loading={busy}
          loadingText="Uploading…"
          disabled={!files[0]?.file || files[0]?.status === 'done'}
          onClick={start}
        >
          Upload recording
        </Button>
      </div>
    </Stack>
  );
}
