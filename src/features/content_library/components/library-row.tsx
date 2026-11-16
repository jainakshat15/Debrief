import { FileText } from 'lucide-react';
import { Badge } from '@/components/ui';
import { CONTENT_TYPE_META, LIBRARY_STATUS } from '../lib/content-types';
import { ContentTypeBadge } from './content-type-badge';
import {
  editHref,
  itemHref,
  type LibraryAssignmentDTO,
  type LibraryItemDTO,
  type LibraryRowDTO,
} from './types';

/** Helpers for library rows (content items and assignments). Server-safe. */

export const isAssignment = (r: LibraryRowDTO): r is LibraryAssignmentDTO => r.type === 'assignment';
export const typeLabel = (r: LibraryRowDTO) =>
  isAssignment(r) ? 'Assignment' : CONTENT_TYPE_META[r.type].label;
export const rowHref = (r: LibraryRowDTO) => (isAssignment(r) ? `/teach/assignments/${r.id}` : itemHref(r));
export const rowEditHref = (r: LibraryRowDTO) =>
  isAssignment(r) ? `/teach/assignments/${r.id}/edit` : editHref(r);

export function StatusPill({ status }: { status: LibraryItemDTO['status'] }) {
  const s = LIBRARY_STATUS[status];
  return (
    <Badge tone={s.tone} title={s.tip}>
      {s.label}
    </Badge>
  );
}

/** Type chip for a row: the content type, or "Assignment". */
export function RowTypeBadge({ r }: { r: LibraryRowDTO }) {
  if (!isAssignment(r)) return <ContentTypeBadge type={r.type} />;
  return (
    <Badge tone="warning" icon={<FileText aria-hidden className="size-3.5" />}>
      Assignment
    </Badge>
  );
}

/** Status chip for a row; a closed assignment says so. */
export function RowStatus({ r }: { r: LibraryRowDTO }) {
  if (isAssignment(r) && r.closed)
    return (
      <Badge tone="neutral" title="Closed: students can’t hand in any more.">
        Closed
      </Badge>
    );
  return <StatusPill status={r.status} />;
}
