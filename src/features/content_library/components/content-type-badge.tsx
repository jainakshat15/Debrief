import {
  BookOpen,
  Briefcase,
  Layers,
  Link as LinkIcon,
  ListChecks,
  PencilLine,
  ScrollText,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import { Badge, type Tone } from '@/components/ui';
import type { ContentType } from '@/db/schema/content';
import { CONTENT_TYPE_META } from '../lib/content-types';

export const CONTENT_TYPE_ICONS: Record<ContentType, LucideIcon> = {
  quiz: ListChecks,
  notes: BookOpen,
  flashcards: Layers,
  practice: PencilLine,
  cheatsheet: ScrollText,
  case_study: Briefcase,
  file: Upload,
  link: LinkIcon,
};

/** Tone per type (always paired with the word, never colour alone). */
export const CONTENT_TYPE_TONES: Record<ContentType, Tone> = {
  quiz: 'info',
  notes: 'accent',
  flashcards: 'accent',
  practice: 'warning',
  cheatsheet: 'info',
  case_study: 'warning',
  file: 'neutral',
  link: 'neutral',
};

/** "Quiz", "Study notes"… chip with an icon. Server-safe. */
export function ContentTypeBadge({ type, size = 'sm' }: { type: ContentType; size?: 'sm' | 'md' }) {
  const Icon = CONTENT_TYPE_ICONS[type];
  return (
    <Badge tone={CONTENT_TYPE_TONES[type]} size={size} icon={<Icon aria-hidden className="size-3.5" />}>
      {CONTENT_TYPE_META[type].label}
    </Badge>
  );
}
