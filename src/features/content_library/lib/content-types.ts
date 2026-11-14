/**
 * Content type catalog (isomorphic): labels, create-menu copy, which types carry an item-level difficulty and which
 * the AI can make. Quizzes appear only when the `quizzes` feature is on (callers filter with `visibleTypes`).
 */
import type { ContentType } from '@/db/schema/content';

export type { ContentType };

export interface ContentTypeMeta {
  type: ContentType;
  label: string;
  /** Plural unit for counts ("12 cards"). */
  unit: string | null;
  /** One line for the Create menu. */
  description: string;
  /** lucide icon name. */
  icon: string;
  /** Default number of items the AI makes. */
  defaultCount: number;
  /** Item-level difficulty (quizzes derive theirs from their questions). */
  itemDifficulty: boolean;
  /** The AI can draft this type. */
  aiGenerated: boolean;
  /** How students finish it: mark as done, or take it (quizzes). */
  completion: 'mark_done' | 'take';
}

export const CONTENT_TYPE_META: Record<ContentType, ContentTypeMeta> = {
  quiz: {
    type: 'quiz',
    label: 'Quiz',
    unit: 'questions',
    description: 'Questions with auto-marking, a timer and AI drafting',
    icon: 'ListChecks',
    defaultCount: 10,
    itemDifficulty: false,
    aiGenerated: true,
    completion: 'take',
  },
  notes: {
    type: 'notes',
    label: 'Study notes',
    unit: 'sections',
    description: 'Readable notes on the chosen topics',
    icon: 'BookOpen',
    defaultCount: 4,
    itemDifficulty: true,
    aiGenerated: true,
    completion: 'mark_done',
  },
  flashcards: {
    type: 'flashcards',
    label: 'Flashcards',
    unit: 'cards',
    description: 'Key terms students flip to revise',
    icon: 'Layers',
    defaultCount: 8,
    itemDifficulty: true,
    aiGenerated: true,
    completion: 'mark_done',
  },
  practice: {
    type: 'practice',
    label: 'Practice set',
    unit: 'problems',
    description: 'Problems to work through, with hints and worked answers',
    icon: 'PencilLine',
    defaultCount: 4,
    itemDifficulty: true,
    aiGenerated: true,
    completion: 'mark_done',
  },
  cheatsheet: {
    type: 'cheatsheet',
    label: 'Cheat sheet',
    unit: 'sections',
    description: 'One page of formulas, rules and key facts',
    icon: 'ScrollText',
    defaultCount: 4,
    itemDifficulty: true,
    aiGenerated: true,
    completion: 'mark_done',
  },
  case_study: {
    type: 'case_study',
    label: 'Case study',
    unit: 'sections',
    description: 'A real-world scenario with questions to think through',
    icon: 'Briefcase',
    defaultCount: 3,
    itemDifficulty: true,
    aiGenerated: true,
    completion: 'mark_done',
  },
  file: {
    type: 'file',
    label: 'Uploaded file',
    unit: null,
    description: 'Notes, slides, worksheets or videos you already have',
    icon: 'Upload',
    defaultCount: 0,
    itemDifficulty: false,
    aiGenerated: false,
    completion: 'mark_done',
  },
  link: {
    type: 'link',
    label: 'Link',
    unit: null,
    description: 'A web page or video to read or watch',
    icon: 'Link',
    defaultCount: 0,
    itemDifficulty: false,
    aiGenerated: false,
    completion: 'mark_done',
  },
};

/** Create menu order (the prototype's six, then the extra types). Assignments are added by the page when on. */
export const CREATE_ORDER: readonly ContentType[] = [
  'quiz',
  'notes',
  'flashcards',
  'practice',
  'file',
  'cheatsheet',
  'case_study',
  'link',
];

/** Types a teacher (or student) may see, given whether quizzes are on. */
export function visibleTypes(quizzesOn: boolean): ContentType[] {
  return CREATE_ORDER.filter((t) => quizzesOn || t !== 'quiz');
}

export type SectionedType = 'notes' | 'cheatsheet' | 'case_study';
export function isSectioned(type: ContentType): type is SectionedType {
  return type === 'notes' || type === 'cheatsheet' || type === 'case_study';
}

export const CONTENT_SOURCE_LABELS = { ai: 'Made by AI', upload: 'Uploaded', manual: 'Written by you' } as const;

/** Library status shown to the teacher (derived: draft, shared with someone, or saved but not shared). */
export type LibraryStatus = 'draft' | 'shared' | 'notshared';
export const LIBRARY_STATUS: Record<LibraryStatus, { label: string; tip: string; tone: 'warning' | 'success' | 'neutral' }> =
  {
    shared: { label: 'Shared', tip: 'Students have it.', tone: 'success' },
    notshared: {
      label: 'Not shared',
      tip: 'Saved, but no student has it yet. Use Share to give it to a batch.',
      tone: 'neutral',
    },
    draft: {
      label: 'Draft',
      tip: 'Not finished. Students can’t get it until you save it as ready.',
      tone: 'warning',
    },
  };
