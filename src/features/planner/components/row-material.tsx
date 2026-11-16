'use client';

import { useRef, useState } from 'react';
import { BookOpen, FileText, Paperclip, Upload, X } from 'lucide-react';
import {
  Button,
  Chip,
  Combobox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  IconButton,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { createPlanMaterialAction } from '../actions';
import type { PlanMaterial, PlanRow } from '../types';

const ACCEPT = '.pdf,.ppt,.pptx,.doc,.docx,application/pdf';
const MAX_MB = 50;

/** Uploads a file for the content library (presigned PUT, then confirm). Returns the file id. */
async function uploadFile(orgId: string, file: File): Promise<string> {
  const res = await fetch('/api/files/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      orgId,
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      purpose: 'content',
      feature: 'content_library',
    }),
  });
  const json = (await res.json().catch(() => null)) as
    | {
        ok: true;
        data: { fileId: string; uploadUrl: string; method?: string; headers?: Record<string, string> };
      }
    | { ok: false; error: { message: string } }
    | null;
  if (!json || !json.ok) throw new Error(json && !json.ok ? json.error.message : 'Couldn’t start the upload');
  const { fileId, uploadUrl, method, headers } = json.data;
  const put = await fetch(uploadUrl, { method: method ?? 'PUT', headers: headers ?? {}, body: file });
  if (!put.ok) throw new Error('The upload failed. Try again.');
  const confirm = await fetch(`/api/files/${fileId}`, { method: 'PATCH' });
  if (!confirm.ok) throw new Error('The upload didn’t finish. Try again.');
  return fileId;
}

/**
 * Per-row pre-class material (prototype "Attach PDF"): pick an item from the library or upload a file. When the row
 * is scheduled it is shared with the row's students as this class's content. Rendered only when `content_library`
 * is on.
 */
export function RowMaterial({
  label,
  row,
  done,
  orgId,
  options,
  info,
  onPick,
  onAdded,
}: {
  label: string;
  row: PlanRow;
  done: boolean;
  orgId: string;
  options: PlanMaterial[];
  info: Record<string, PlanMaterial>;
  onPick: (id: string | null) => void;
  onAdded: (m: PlanMaterial) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const current = row.materialItemId ? info[row.materialItemId] : undefined;

  async function upload(file: File) {
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(`Files can be up to ${MAX_MB} MB.`);
      return;
    }
    setUploading(true);
    try {
      const fileId = await uploadFile(orgId, file);
      const r = await createPlanMaterialAction({
        fileId,
        title: file.name.replace(/\.[^.]+$/, '') || file.name,
      });
      if (!r.ok) throw new Error(r.error.message);
      onAdded(r.data);
      onPick(r.data.id);
      toast.success(`${file.name} attached`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The upload failed. Try again.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  if (row.materialItemId) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <Chip
          icon={<FileText aria-hidden />}
          title={done ? 'Shared as pre-class material' : 'Shared as pre-class material when you schedule'}
        >
          <span className="max-w-[12rem] truncate">{current?.title ?? 'Material from your library'}</span>
        </Chip>
        {!done && (
          <IconButton
            size="sm"
            label={`Remove the material from ${label}`}
            icon={<X />}
            onClick={() => onPick(null)}
          />
        )}
      </div>
    );
  }
  if (done) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="ghost"
            className="justify-self-start"
            iconLeft={<Paperclip aria-hidden />}
            loading={uploading}
            loadingText="Uploading…"
            aria-label={`Attach pre-class material to ${label}`}
          >
            Attach material
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem icon={<Upload />} onSelect={() => fileRef.current?.click()}>
            Upload a PDF or slides…
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<BookOpen />}
            disabled={options.length === 0}
            onSelect={() => setPickOpen(true)}
          >
            From your library…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Upload a file for ${label}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      <Dialog open={pickOpen} onOpenChange={setPickOpen}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Pre-class material</DialogTitle>
            <DialogDescription>
              Students get it as this class’s content when you schedule the class. Drafts are published then.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Field label="From your library">
              <Combobox
                value={choice}
                onValueChange={(v) => setChoice(v)}
                placeholder="Choose an item…"
                searchPlaceholder="Search your library…"
                emptyMessage="Nothing in your library matches"
                options={options.map((m) => ({
                  value: m.id,
                  label: m.title,
                  group: m.typeLabel,
                  description: m.draft ? 'Draft · published when the class is scheduled' : undefined,
                }))}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => setPickOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!choice}
              onClick={() => {
                if (choice) onPick(choice);
                setPickOpen(false);
              }}
            >
              Attach
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
