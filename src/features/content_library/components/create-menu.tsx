'use client';

import { ChevronDown, FileText, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui';
import type { ContentType } from '@/db/schema/content';
import { GenerateDialog } from '@/features/ai_content/ui';
import { CONTENT_TYPE_META } from '../lib/content-types';
import { CONTENT_TYPE_ICONS } from './content-type-badge';
import {
  contextQuery,
  type ClassDTO,
  type CreateContext,
  type LibraryFlags,
  type SyllabusDTO,
} from './types';

const MAIN: ContentType[] = ['quiz', 'notes', 'flashcards', 'practice', 'file'];
const MORE: ContentType[] = ['cheatsheet', 'case_study', 'link'];

type GeneratableType = 'notes' | 'flashcards' | 'practice' | 'cheatsheet' | 'case_study';

function generatable(t: ContentType): t is GeneratableType {
  return t === 'notes' || t === 'flashcards' || t === 'practice' || t === 'cheatsheet' || t === 'case_study';
}

/**
 * One "Create" button wherever content lives (library, class Content tab). Quiz opens the quiz builder, Assignment the
 * assignment form (when that feature is on), text types open the AI configure step when AI content is on, otherwise
 * the editor; uploads and links open the editor.
 */
export function CreateMenu({
  context,
  flags,
  syllabus,
  classes,
  label = 'Create',
  size = 'md',
}: {
  context: CreateContext;
  flags: LibraryFlags;
  syllabus: SyllabusDTO;
  classes: ClassDTO[];
  label?: string;
  size?: 'sm' | 'md';
}) {
  const router = useRouter();
  const [genType, setGenType] = useState<GeneratableType | null>(null);

  const pick = (t: ContentType) => {
    if (t === 'quiz') return router.push(`/teach/quizzes/new${contextQuery(context)}`);
    if (flags.aiOn && generatable(t)) return setGenType(t);
    router.push(`/teach/library/new${contextQuery(context, { type: t })}`);
  };

  const item = (t: ContentType) => {
    const Icon = CONTENT_TYPE_ICONS[t];
    const meta = CONTENT_TYPE_META[t];
    return (
      <DropdownMenuItem key={t} icon={<Icon aria-hidden />} onSelect={() => pick(t)}>
        <span className="grid">
          <span className="font-semibold">{t === 'file' ? 'Upload a file' : meta.label}</span>
          <span className="text-caption text-ink-3">{meta.description}</span>
        </span>
      </DropdownMenuItem>
    );
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="primary"
            size={size}
            iconLeft={<Plus aria-hidden />}
            iconRight={<ChevronDown aria-hidden />}
          >
            {label}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[min(320px,calc(100vw-32px))]">
          {MAIN.filter((t) => t !== 'quiz' || flags.quizzesOn).map(item)}
          {flags.assignmentsOn ? (
            <DropdownMenuItem
              icon={<FileText aria-hidden />}
              onSelect={() => router.push(`/teach/assignments/new${contextQuery(context)}`)}
            >
              <span className="grid">
                <span className="font-semibold">Assignment</span>
                <span className="text-caption text-ink-3">Written work or file uploads that you grade</span>
              </span>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>More</DropdownMenuLabel>
          {MORE.map(item)}
        </DropdownMenuContent>
      </DropdownMenu>
      {genType ? (
        <GenerateDialog
          open
          onOpenChange={(o) => {
            if (!o) setGenType(null);
          }}
          type={genType}
          meta={CONTENT_TYPE_META[genType]}
          context={context}
          scratchHref={(where) => `/teach/library/new${contextQuery(where, { type: genType })}`}
          syllabus={syllabus}
          classes={classes}
          difficultyOn={flags.difficultyOn}
        />
      ) : null}
    </>
  );
}
