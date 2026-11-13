"use client";

import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { CircleAlert, CircleCheck, FileText, UploadCloud, X } from "lucide-react";
import { cn } from "./cn";
import { useFieldControlProps } from "./field";

export interface DropzoneFile {
  /** Stable id (e.g. from your upload state). */
  id: string;
  file?: File;
  name: string;
  size: number;
  /** 0–100 while uploading; omit when not started. */
  progress?: number;
  status?: "queued" | "uploading" | "done" | "error";
  error?: string;
}

export interface FileDropzoneProps {
  files: DropzoneFile[];
  onFilesChange: (files: DropzoneFile[]) => void;
  /** Same format as <input accept>, e.g. ".pdf,image/*". */
  accept?: string;
  /** Bytes. */
  maxSize?: number;
  maxFiles?: number;
  multiple?: boolean;
  disabled?: boolean;
  /** Main line, e.g. "Drop the recording here". */
  title?: ReactNode;
  /** Helper line; defaults to accepted types and size limit. */
  description?: ReactNode;
  /** Called when files are rejected (also shown inline). */
  onReject?: (errors: string[]) => void;
  id?: string;
  className?: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
}

function matchesAccept(file: File, accept: string | undefined): boolean {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule.startsWith(".")) return name.endsWith(rule);
      if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
}

let counter = 0;
function newFileId(): string {
  counter += 1;
  return `file-${Date.now().toString(36)}-${counter}`;
}

/** Drag and drop (or browse) files with type/size/count checks. Upload logic stays with the caller. */
export function FileDropzone({
  files,
  onFilesChange,
  accept,
  maxSize,
  maxFiles,
  multiple = true,
  disabled,
  title = "Drop files here or browse",
  description,
  onReject,
  id,
  className,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const descId = useId();
  const errId = useId();
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const wired = useFieldControlProps({ id, disabled });
  const limit = multiple ? (maxFiles ?? Infinity) : 1;
  const full = files.length >= limit;

  const hint =
    description ??
    [accept ? `Accepted: ${accept.split(",").map((a) => a.trim()).join(", ")}` : null, maxSize ? `up to ${formatBytes(maxSize)} each` : null, Number.isFinite(limit) && limit > 1 ? `max ${limit} files` : null]
      .filter(Boolean)
      .join(" · ");

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const problems: string[] = [];
    const accepted: DropzoneFile[] = [];
    let room = limit === Infinity ? Infinity : limit - (multiple ? files.length : 0);
    for (const file of incoming) {
      if (!matchesAccept(file, accept)) {
        problems.push(`${file.name}: this file type isn't accepted.`);
      } else if (maxSize !== undefined && file.size > maxSize) {
        problems.push(`${file.name}: larger than ${formatBytes(maxSize)}.`);
      } else if (room <= 0) {
        problems.push(`${file.name}: you can add up to ${limit} file${limit === 1 ? "" : "s"}.`);
      } else {
        accepted.push({ id: newFileId(), file, name: file.name, size: file.size, status: "queued" });
        room -= 1;
      }
    }
    setErrors(problems);
    if (problems.length) onReject?.(problems);
    if (accepted.length) onFilesChange(multiple ? [...files, ...accepted] : accepted);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  return (
    <div data-slot="file-dropzone" className={cn("grid min-w-0 gap-3", className)}>
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = disabled ? "none" : "copy";
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={onDrop}
        className={cn(
          "relative grid place-items-center gap-2 rounded-md border-2 border-dashed border-line-strong bg-surface px-4 py-7 text-center transition-colors",
          "has-[button:focus-visible]:border-accent",
          dragging && "border-accent bg-accent-soft",
          (disabled || full) && "opacity-60",
          (errors.length > 0 || wired["aria-invalid"]) && "border-danger",
        )}
      >
        <span className="inline-grid size-10 place-items-center rounded-full bg-surface-2 text-ink-2" aria-hidden>
          <UploadCloud className="size-5" />
        </span>
        <button
          type="button"
          id={wired.id}
          disabled={disabled || full}
          aria-describedby={[descId, errors.length ? errId : null, wired["aria-describedby"]].filter(Boolean).join(" ")}
          onClick={() => inputRef.current?.click()}
          className="rounded-xs text-[0.9375rem] font-semibold text-ink outline-none after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:underline disabled:cursor-not-allowed"
        >
          {full ? `File limit reached` : title}
        </button>
        {hint && (
          <p id={descId} className="text-caption text-ink-3">
            {hint}
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {errors.length > 0 && (
        <ul id={errId} role="alert" className="grid gap-1 text-caption font-medium text-danger">
          {errors.map((err) => (
            <li key={err} className="flex items-start gap-1.5">
              <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
              {err}
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="grid gap-2" aria-label="Selected files">
          {files.map((f) => {
            const pct = Math.max(0, Math.min(100, Math.round(f.progress ?? 0)));
            const uploading = f.status === "uploading";
            return (
              <li key={f.id} className="grid gap-2 rounded-sm border border-line bg-surface px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <FileText aria-hidden className="size-5 shrink-0 text-ink-3" />
                  <div className="grid min-w-0 flex-1">
                    <span className="truncate text-small font-semibold text-ink">{f.name}</span>
                    <span className="text-caption text-ink-3 tabular">
                      {formatBytes(f.size)}
                      {uploading && ` · ${pct}%`}
                      {f.status === "done" && " · Uploaded"}
                    </span>
                  </div>
                  {f.status === "done" && <CircleCheck aria-label="Uploaded" className="size-4 shrink-0 text-success" />}
                  {f.status === "error" && <CircleAlert aria-label="Upload failed" className="size-4 shrink-0 text-danger" />}
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    disabled={disabled}
                    onClick={() => onFilesChange(files.filter((x) => x.id !== f.id))}
                    className="inline-grid size-8 shrink-0 place-items-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink focus-visible:focus-ring max-md:size-10"
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                </div>
                {uploading && (
                  <div
                    role="progressbar"
                    aria-label={`Uploading ${f.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                    className="h-1.5 overflow-hidden rounded-full bg-surface-2"
                  >
                    <div className="h-full rounded-full bg-accent transition-[width] duration-(--motion-base)" style={{ width: `${pct}%` }} />
                  </div>
                )}
                {f.error && <p className="text-caption font-medium text-danger">{f.error}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
