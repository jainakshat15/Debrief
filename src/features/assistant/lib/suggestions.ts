import type { PageKind } from './page-context';

/**
 * Suggestion chips for the page the teacher is on, and the Ask / Plan / Do examples of an empty chat. Each chip names
 * the feature it needs, so a teacher never sees a suggestion for something they have switched off. Pure.
 */
interface Chip {
  text: string;
  needs: string;
}

function forPage(page: PageKind, batch: string): Chip[] {
  switch (page) {
    case 'class':
      return [
        { text: 'Summarise this class', needs: 'summaries' },
        { text: 'Who is invited to this class?', needs: 'scheduling' },
        { text: 'Make a 5 question quiz for this class', needs: 'ai_content' },
        { text: 'Message the batch about this class', needs: 'messaging' },
      ];
    case 'student':
      return [
        { text: 'How is this student doing?', needs: 'student_insights' },
        { text: 'Add a private note about this student', needs: 'student_insights' },
      ];
    case 'planner':
    case 'syllabus':
      return [
        { text: 'What should I teach next?', needs: 'syllabus' },
        { text: `Plan the next chapter for ${batch} on Mon/Wed at 6pm`, needs: 'scheduling' },
        { text: 'How much of the syllabus have I covered?', needs: 'syllabus' },
      ];
    case 'calendar':
      return [
        { text: "What's on this week?", needs: 'scheduling' },
        { text: `Schedule a class tomorrow at 5pm for ${batch}`, needs: 'scheduling' },
        { text: 'What should I teach next?', needs: 'syllabus' },
      ];
    case 'classes':
      return [
        { text: "What's on today?", needs: 'scheduling' },
        { text: `Schedule a class tomorrow at 5pm for ${batch}`, needs: 'scheduling' },
      ];
    case 'assignments':
    case 'assignment':
    case 'grading':
      return [
        { text: 'What needs grading?', needs: 'assignments' },
        { text: "Remind students who haven't submitted", needs: 'assignments' },
      ];
    case 'messages':
      return [
        { text: 'Show my unread chats', needs: 'messaging' },
        { text: `Post an update to ${batch}`, needs: 'messaging' },
      ];
    case 'students':
    case 'batches':
    case 'batch':
      return [
        { text: 'Who is falling behind?', needs: 'student_insights' },
        { text: `Post an update to ${batch}`, needs: 'messaging' },
      ];
    case 'library':
    case 'content':
    case 'quizzes':
    case 'quiz':
      return [
        { text: 'Make a 10 question quiz on the last class', needs: 'ai_content' },
        { text: 'How did students do in my last quiz?', needs: 'quizzes' },
        { text: 'Find my notes on graphs', needs: 'content_library' },
      ];
    default:
      return [];
  }
}

const GENERAL: Chip[] = [
  { text: 'Who is falling behind?', needs: 'student_insights' },
  { text: 'What needs grading?', needs: 'assignments' },
  { text: "What's on today?", needs: 'scheduling' },
  { text: 'Show my unread chats', needs: 'messaging' },
  { text: 'What should I teach next?', needs: 'syllabus' },
];

function has(features: Iterable<string>) {
  const set = new Set(features);
  return (c: Chip) => set.has(c.needs);
}

/** Up to four chips: page-specific first, then general ones. */
export function suggestionsFor(
  page: PageKind,
  features: Iterable<string>,
  batchName?: string | null,
): string[] {
  const ok = has(features);
  const batch = batchName || 'my batch';
  const out: string[] = [];
  for (const chip of [...forPage(page, batch), ...GENERAL]) {
    if (ok(chip) && !out.includes(chip.text)) out.push(chip.text);
    if (out.length === 4) break;
  }
  return out;
}

export interface ExampleGroup {
  label: 'Ask' | 'Plan' | 'Do';
  examples: string[];
}

/** Examples for an empty chat, grouped like the prototype's hello message. Empty groups are dropped. */
export function welcomeExamples(features: Iterable<string>, batchName?: string | null): ExampleGroup[] {
  const ok = has(features);
  const batch = batchName || 'my batch';
  const groups: { label: ExampleGroup['label']; chips: Chip[] }[] = [
    {
      label: 'Ask',
      chips: [
        { text: 'Who is falling behind?', needs: 'student_insights' },
        { text: 'What needs grading?', needs: 'assignments' },
        { text: "What's on this week?", needs: 'scheduling' },
        { text: 'Show my unread chats', needs: 'messaging' },
      ],
    },
    {
      label: 'Plan',
      chips: [
        { text: 'What should I teach next?', needs: 'syllabus' },
        { text: `Plan the next chapter for ${batch} on Mon/Wed at 6pm`, needs: 'scheduling' },
      ],
    },
    {
      label: 'Do',
      chips: [
        { text: `Schedule a class tomorrow at 5pm for ${batch}`, needs: 'scheduling' },
        { text: `Post an update to ${batch}`, needs: 'messaging' },
        { text: "Remind students who haven't submitted", needs: 'assignments' },
      ],
    },
  ];
  return groups
    .map((g) => ({ label: g.label, examples: g.chips.filter(ok).map((c) => c.text) }))
    .filter((g) => g.examples.length > 0);
}
