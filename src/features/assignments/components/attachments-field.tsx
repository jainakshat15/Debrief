'use client';

import { useEffect, useRef, useState } from 'react';
import { FileDropzone, type DropzoneFile } from '@/components/ui';
import { requestAttachmentUploadAction } from '../actions';

export interface UploadedAttachment {
  fileId: string;
  name: string;
  size: number;
}

type Item = DropzoneFile & { fileId?: string };

const MAX_MB = 50;

/**
 * Teacher attachments ("Files for students"): uploads each file straight away
 * (presigned PUT, then confirm with PATCH /api/files/<id>) and reports the ready file ids.
 */
export function AttachmentsField({
  initial,
  onChange,
  onBusyChange,
}: {
  initial: UploadedAttachment[];
  onChange: (fileIds: string[]) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>(() =>
    initial.map((f) => ({ id: f.fileId, fileId: f.fileId, name: f.name, size: f.size, status: 'done' as const })),
  );
  const onChangeRef = useRef(onChange);
  const onBusyRef = useRef(onBusyChange);
  useEffect(() => {
    onChangeRef.current = onChange;
    onBusyRef.current = onBusyChange;
  });

  useEffect(() => {
    onChangeRef.current(items.flatMap((i) => (i.status === 'done' && i.fileId ? [i.fileId] : [])));
    onBusyRef.current?.(items.some((i) => i.status === 'uploading' || i.status === 'queued'));
  }, [items]);

  const patch = (id: string, change: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));

  async function upload(item: Item) {
    const file = item.file;
    if (!file) return;
    patch(item.id, { status: 'uploading', progress: 10, error: undefined });
    const res = await requestAttachmentUploadAction({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
    if (!res.ok) {
      const fieldMessage = res.error.fieldErrors?.file?.[0];
      patch(item.id, { status: 'error', progress: undefined, error: fieldMessage ?? res.error.message });
      return;
    }
    try {
      patch(item.id, { progress: 40 });
      const put = await fetch(res.data.uploadUrl, { method: res.data.method, headers: res.data.headers, body: file });
      if (!put.ok) throw new Error('upload');
      patch(item.id, { progress: 80 });
      const confirm = await fetch(`/api/files/${res.data.fileId}`, { method: 'PATCH' });
      if (!confirm.ok) throw new Error('confirm');
      patch(item.id, { status: 'done', progress: 100, fileId: res.data.fileId });
    } catch {
      patch(item.id, { status: 'error', progress: undefined, error: 'Upload failed. Remove it and try again.' });
    }
  }

  function handleChange(next: DropzoneFile[]) {
    const known = new Map(items.map((i) => [i.id, i]));
    const added = next.filter((n) => !known.has(n.id));
    setItems(next.map((n) => known.get(n.id) ?? { ...n, status: 'queued' }));
    for (const a of added) void upload(a);
  }

  return (
    <FileDropzone
      files={items}
      onFilesChange={handleChange}
      maxFiles={10}
      maxSize={MAX_MB * 1024 * 1024}
      accept=".pdf,.doc,.docx,.odt,.rtf,.xls,.xlsx,.ods,.csv,.ppt,.pptx,.odp,.txt,.md,.json,.zip,image/png,image/jpeg,image/gif,image/webp"
      title="Add files"
      description={`PDF, documents, slides, spreadsheets, images or zip · up to ${MAX_MB} MB each · max 10 files`}
    />
  );
}
