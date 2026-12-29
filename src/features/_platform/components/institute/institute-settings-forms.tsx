'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImageUp, Save, Trash2 } from 'lucide-react';
import {
  BrandStyle,
  Button,
  Card,
  CardBody,
  CardHeader,
  Combobox,
  Field,
  FileDropzone,
  Input,
  Select,
  isHexColor,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { saveBrandingAction, saveInstituteSettingsAction } from '../../actions/institute';
import { INSTITUTION_KINDS } from '../../schemas';

const PRESET_COLOURS = [
  '#0f766e',
  '#4f46e5',
  '#c2410c',
  '#be123c',
  '#334155',
  '#7c3aed',
  '#0369a1',
  '#15803d',
];

export interface SettingsValues {
  orgId: string;
  name: string;
  timeZone: string;
  kind: string;
  aiMaxTier: string | null;
  botName: string;
}

export function InstituteSettingsForm({
  initial,
  tiers,
  botOn,
}: {
  /** The server has a meeting bot (Recall key): its display name can be set. */
  botOn: boolean;
  initial: SettingsValues;
  tiers: { key: string; label: string }[];
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const zones = useMemo(() => {
    let list: string[] = [];
    try {
      list = Intl.supportedValuesOf('timeZone');
    } catch {
      list = ['Asia/Kolkata', 'UTC'];
    }
    if (!list.includes(initial.timeZone)) list = [initial.timeZone, ...list];
    return list.map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
  }, [initial.timeZone]);
  const save = useAction(saveInstituteSettingsAction, {
    onSuccess: () => {
      toast.success('Institute settings saved');
      router.refresh();
    },
  });
  const err = (k: string) => save.fieldErrors?.[k]?.[0];
  return (
    <Card>
      <CardHeader title="Institute details" />
      <CardBody>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save.execute({ ...v, kind: v.kind || undefined, botName: v.botName || undefined });
          }}
        >
          <Field label="Institute name" required error={err('name')}>
            <Input value={v.name} onChange={(e) => setV((p) => ({ ...p, name: e.target.value }))} />
          </Field>
          <Field label="Type of institute" optional>
            <Select
              value={v.kind || undefined}
              onValueChange={(kind) => setV((p) => ({ ...p, kind }))}
              options={INSTITUTION_KINDS.map((k) => ({ value: k, label: k }))}
              placeholder="Choose a type"
            />
          </Field>
          <Field
            label="Time zone"
            info="Used for class times when a teacher hasn’t set their own."
            error={err('timeZone')}
          >
            <Combobox
              options={zones}
              value={v.timeZone}
              onValueChange={(z) => z && setV((p) => ({ ...p, timeZone: z }))}
              clearable={false}
            />
          </Field>
          {tiers.length > 0 && (
            <Field
              label="Highest AI quality"
              info="Teachers here can pick any AI quality up to this one. Higher tiers write better content and cost more."
              error={err('aiMaxTier')}
            >
              <Select
                value={v.aiMaxTier ?? 'none'}
                onValueChange={(t) => setV((p) => ({ ...p, aiMaxTier: t === 'none' ? null : t }))}
                options={[
                  { value: 'none', label: 'No limit' },
                  ...tiers.map((t) => ({ value: t.key, label: t.label })),
                ]}
              />
            </Field>
          )}
          {botOn && (
            <Field
              label="Recorder name"
              optional
              hint="What the notetaker bot is called in meetings, e.g. “BrightPath Notetaker”."
            >
              <Input
                value={v.botName}
                maxLength={60}
                onChange={(e) => setV((p) => ({ ...p, botName: e.target.value }))}
              />
            </Field>
          )}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" iconLeft={<Save />} loading={save.isPending}>
              Save details
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

interface UploadUrlResponse {
  ok: boolean;
  data?: { fileId: string; uploadUrl: string; method: string; headers?: Record<string, string> };
  error?: { message: string };
}

async function uploadLogo(orgId: string, file: File): Promise<string> {
  const res = await fetch('/api/files/upload-url', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      orgId,
      filename: file.name,
      mimeType: file.type || 'image/png',
      sizeBytes: file.size,
      purpose: 'logo',
    }),
  });
  const json = (await res.json()) as UploadUrlResponse;
  if (!json.ok || !json.data) throw new Error(json.error?.message ?? 'Couldn’t start the upload');
  const put = await fetch(json.data.uploadUrl, {
    method: json.data.method || 'PUT',
    headers: json.data.headers,
    body: file,
  });
  if (!put.ok) throw new Error('The upload failed. Try again.');
  const confirm = await fetch(`/api/files/${json.data.fileId}`, { method: 'PATCH' });
  if (!confirm.ok) throw new Error('Couldn’t finish the upload. Try again.');
  return json.data.fileId;
}

/** Logo and accent colour; the preview repaints live in light and dark. */
export function BrandingForm({
  orgId,
  orgName,
  brandColor,
  logoUrl,
}: {
  orgId: string;
  orgName: string;
  brandColor: string | null;
  logoUrl: string | null;
}) {
  const router = useRouter();
  const [color, setColor] = useState(brandColor ?? '#0f766e');
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const save = useAction(saveBrandingAction, {
    onSuccess: () => {
      toast.success('Branding saved');
      setFiles([]);
      router.refresh();
    },
  });
  const valid = isHexColor(color);
  const preview = valid ? color : '#0f766e';

  const submit = async (removeLogo = false) => {
    let logoFileId: string | null | undefined;
    if (removeLogo) logoFileId = null;
    const file = files[0]?.file;
    if (file && !removeLogo) {
      setUploading(true);
      try {
        logoFileId = await uploadLogo(orgId, file);
      } catch (e) {
        setUploading(false);
        toast.error(e instanceof Error ? e.message : 'Upload failed');
        return;
      }
      setUploading(false);
    }
    await save.execute({ orgId, brandColor: valid ? color : null, logoFileId });
  };

  return (
    <Card>
      <CardHeader
        title="Branding"
        description="Your logo and colour appear for every teacher and student in this institute."
      />
      <CardBody className="grid gap-5">
        <div className="grid gap-2">
          <p className="text-small font-semibold text-ink">Accent colour</p>
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_COLOURS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Use ${c}`}
                aria-pressed={color.toLowerCase() === c}
                onClick={() => setColor(c)}
                className="size-9 rounded-full border-2 border-surface shadow-[0_0_0_1px_var(--line-strong)] focus-visible:focus-ring aria-pressed:shadow-[0_0_0_2px_var(--ink)]"
                style={{ background: c }}
              />
            ))}
            <label className="sr-only" htmlFor="brand-colour-picker">
              Pick any colour
            </label>
            <input
              id="brand-colour-picker"
              type="color"
              value={preview}
              onChange={(e) => setColor(e.target.value)}
              className="size-9 cursor-pointer rounded-full border border-line-strong bg-surface p-0.5"
            />
          </div>
          <Field
            label="Hex value"
            error={valid ? undefined : 'Use a colour like #0f766e'}
            className="max-w-48"
          >
            <Input
              value={color}
              onChange={(e) => setColor(e.target.value.trim())}
              className="font-mono"
              maxLength={7}
            />
          </Field>
          <p className="text-caption text-ink-3">
            We adjust the shade if needed so text stays readable in light and dark mode.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2" aria-label="Preview">
          {(['light', 'dark'] as const).map((t) => (
            <div
              key={t}
              id={`brand-preview-${t}`}
              data-theme={t}
              className="grid gap-2 rounded-md border border-line bg-surface p-4 text-ink"
            >
              <BrandStyle color={preview} scope={`#brand-preview-${t}`} />
              <p className="eyebrow">{t === 'light' ? 'Light' : 'Dark'} preview</p>
              <p className="font-semibold">{orgName}</p>
              <span className="w-fit rounded-sm bg-accent px-3 py-1.5 text-small font-semibold text-accent-contrast">
                Schedule class
              </span>
              <span className="w-fit rounded-sm bg-accent-soft px-2 py-1 text-caption font-semibold text-accent-ink">
                Selected
              </span>
            </div>
          ))}
        </div>
        <div className="grid gap-2">
          <p className="text-small font-semibold text-ink">Logo</p>
          {logoUrl && (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL from /api/files */}
              <img
                src={logoUrl}
                alt={`${orgName} logo`}
                className="size-14 rounded-md border border-line bg-surface object-contain"
              />
              <Button size="sm" variant="danger-ghost" iconLeft={<Trash2 />} onClick={() => submit(true)}>
                Remove logo
              </Button>
            </div>
          )}
          <FileDropzone
            files={files}
            onFilesChange={setFiles}
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            maxFiles={1}
            maxSize={2 * 1024 * 1024}
            title={logoUrl ? 'Drop a new logo here' : 'Drop your logo here'}
            description="PNG, JPG, SVG or WebP, up to 2 MB. Square works best."
          />
        </div>
        <div className="flex justify-end">
          <Button
            variant="primary"
            iconLeft={files.length ? <ImageUp /> : <Save />}
            loading={uploading || save.isPending}
            onClick={() => submit()}
          >
            Save branding
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
