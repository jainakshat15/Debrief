import { Paperclip, X } from 'lucide-react';
import { Button, formatBytes, IconButton } from '@/components/ui';

/** A downloadable file: name and size, opening the platform file route (permission checked there). */
export function FileChip({
  id,
  filename,
  sizeBytes,
  onRemove,
}: {
  id: string;
  filename: string;
  sizeBytes: number;
  onRemove?: () => void;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1">
      <Button asChild variant="outline" size="sm" iconLeft={<Paperclip aria-hidden />} className="max-w-full">
        <a href={`/api/files/${id}`} target="_blank" rel="noopener noreferrer">
          <span className="min-w-0 truncate">{filename}</span>
          <span className="shrink-0 text-caption text-ink-3">{formatBytes(sizeBytes)}</span>
        </a>
      </Button>
      {onRemove && <IconButton label={`Remove ${filename}`} icon={<X />} size="sm" onClick={onRemove} />}
    </span>
  );
}
