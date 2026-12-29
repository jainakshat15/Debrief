import { FEATURE_KEYS, type FeatureKey } from './keys';
import type { FeatureCategory, FeatureDefinition } from './types';

/**
 * Static facts about every feature: names, dependencies, default price, who it is for. Pure data so the entitlement
 * engine (in lib) can resolve dependencies without importing src/features. Manifests in src/features/<key>/manifest.ts
 * spread their entry from here and add nav and UI contributions.
 *
 * Prices: everything that costs the platform nothing to run is free (₹0) and forms the free starter pack; only what
 * calls an AI model on every use has a price. An admin can change any price; the pack is always "the ₹0 features".
 */
export const FEATURE_CATALOG = {
  scheduling: {
    key: 'scheduling',
    name: 'Classes and calendar',
    description: 'Schedule classes with a meeting link, see them on a calendar and send invites.',
    category: 'classes',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'See upcoming classes on a calendar and join with one click.',
  },
  syllabus: {
    key: 'syllabus',
    name: 'Syllabus',
    description:
      'Build a subject → chapter → topic tree and map classes and content to topics.',
    category: 'classes',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'See which topics each class covers.',
  },
  planner: {
    key: 'planner',
    name: 'Class planner',
    description: 'Plan a chapter or term across dates, catch clashes and schedule the whole plan at once.',
    category: 'classes',
    dependsOn: ['scheduling', 'syllabus'],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: false,
    studentBenefit: null,
  },
  recording: {
    key: 'recording',
    name: 'Class recording',
    description:
      'Record online classes from your browser with the class recorder, or upload a recording you already have.',
    category: 'recording',
    dependsOn: ['scheduling'],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Watch the class recording any time.',
  },
  attendance: {
    key: 'attendance',
    name: 'Automatic attendance',
    description:
      'Attendance, time in class and talk time from who was in the recorded meeting. You can change anything.',
    category: 'recording',
    dependsOn: ['recording'],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'See their own attendance.',
  },
  summaries: {
    key: 'summaries',
    name: 'AI class summaries',
    description: 'Quick review after class, topic summaries and a video timeline of the topics covered.',
    category: 'recording',
    dependsOn: ['recording'],
    defaultPricePaise: 39_900,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Read a summary of every class with a topic timeline and key moments.',
  },
  class_qa: {
    key: 'class_qa',
    name: 'Questions on the recording',
    description: 'Students ask about a moment in the recording; you answer on the timeline.',
    category: 'recording',
    dependsOn: ['summaries'],
    defaultPricePaise: 14_900,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Ask about any moment in the recording.',
  },
  content_library: {
    key: 'content_library',
    name: 'Content library',
    description: 'Notes, files, practice sets and flashcards in folders and topics, shared to batches.',
    category: 'content',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Open notes, files, practice sets and flashcards you share.',
  },
  ai_content: {
    key: 'ai_content',
    name: 'AI-made content',
    description: 'Generate quizzes, notes, flashcards and practice from a class or a topic.',
    category: 'content',
    dependsOn: ['content_library'],
    defaultPricePaise: 34_900,
    teacherFacing: true,
    studentFacing: false,
    studentBenefit: null,
  },
  quizzes: {
    key: 'quizzes',
    name: 'Quiz builder',
    description:
      'Build timed quizzes (per quiz or per question) with several question types and auto-grading.',
    category: 'content',
    dependsOn: ['content_library'],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Take quizzes and see their results.',
  },
  difficulty: {
    key: 'difficulty',
    name: 'Difficulty levels',
    description:
      'Easy, medium and hard on questions, quizzes, practice and assignments, with "balance difficulty".',
    category: 'content',
    dependsOn: ['content_library'],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'See the level of each question and their score by difficulty.',
  },
  assignments: {
    key: 'assignments',
    name: 'Assignments and grading',
    description: 'Create assignments, share them to batches, track submissions and grade with feedback.',
    category: 'work',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Submit work (text and files) and see grades and feedback.',
  },
  messaging: {
    key: 'messaging',
    name: 'Messages',
    description: 'One-to-one and batch conversations with your students.',
    category: 'communication',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Message their teacher.',
  },
  notifications: {
    key: 'notifications',
    name: 'Notifications',
    description: 'In-app bell and email digests with one-click actions.',
    category: 'communication',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: true,
    studentBenefit: 'Get in-app and email updates about classes, work and replies.',
  },
  dashboard: {
    key: 'dashboard',
    name: 'Teacher dashboard',
    description:
      'Work to grade, classes to review, waiting for your reply, students falling behind, and your week.',
    category: 'insights',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: false,
    studentBenefit: null,
  },
  student_insights: {
    key: 'student_insights',
    name: 'Student profiles and insights',
    description:
      'Student profiles with attendance, marks and weak topics, private notes and falling-behind flags.',
    category: 'insights',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: true,
    studentFacing: false,
    studentBenefit: null,
  },
  assistant: {
    key: 'assistant',
    name: 'AI assistant',
    description:
      'A chat that answers, plans and takes actions (after you confirm) using your enabled features.',
    category: 'ai',
    dependsOn: [],
    defaultPricePaise: 39_900,
    teacherFacing: true,
    studentFacing: false,
    studentBenefit: null,
  },
  student_portal: {
    key: 'student_portal',
    name: 'Student portal',
    description: 'Students sign in to their own app. When off, students get everything by email only.',
    category: 'students',
    dependsOn: [],
    defaultPricePaise: 0,
    teacherFacing: false,
    studentFacing: true,
    studentBenefit: 'Their own sign-in with classes, content, work and messages in one place.',
  },
} as const satisfies Record<FeatureKey, FeatureDefinition>;

export const FEATURE_CATEGORIES: readonly { key: FeatureCategory; label: string }[] = [
  { key: 'classes', label: 'Classes' },
  { key: 'recording', label: 'Recording and review' },
  { key: 'content', label: 'Content and quizzes' },
  { key: 'work', label: 'Work and grading' },
  { key: 'communication', label: 'Communication' },
  { key: 'insights', label: 'Insights' },
  { key: 'ai', label: 'AI assistant' },
  { key: 'students', label: 'Students' },
];

/** The features that run AI models. One of them must be on before AI helpers inside free features are offered. */
export const AI_FEATURES: readonly FeatureKey[] = ['summaries', 'class_qa', 'ai_content', 'assistant'];

/**
 * Whether the AI helpers inside free features (import a syllabus, suggest a plan) are available: they cost money to
 * run, so the free starter pack doesn't include them.
 */
export function aiHelpersOn(features: ReadonlySet<FeatureKey>): boolean {
  return AI_FEATURES.some((k) => features.has(k));
}

/**
 * Shown to teachers and visitors as locked, "Coming soon": an AI feature the admin hasn't switched on for them (off or
 * beta). Everything else that is off stays invisible. Only the name and description show; nothing of it works.
 */
export function isComingSoon(key: FeatureKey, reason: string | null): boolean {
  return AI_FEATURES.includes(key) && (reason === 'platform_off' || reason === 'not_in_beta');
}

export function getFeatureDefinition(key: FeatureKey): FeatureDefinition {
  return FEATURE_CATALOG[key];
}

export function dependenciesOf(key: FeatureKey): readonly FeatureKey[] {
  return FEATURE_CATALOG[key].dependsOn;
}

/** Features that (directly or transitively) depend on `key`. */
export function dependantsOf(key: FeatureKey): FeatureKey[] {
  const out = new Set<FeatureKey>();
  let frontier: FeatureKey[] = [key];
  while (frontier.length) {
    const next: FeatureKey[] = [];
    for (const k of FEATURE_KEYS) {
      if (out.has(k)) continue;
      if (FEATURE_CATALOG[k].dependsOn.some((d) => frontier.includes(d))) {
        out.add(k);
        next.push(k);
      }
    }
    frontier = next;
  }
  return FEATURE_KEYS.filter((k) => out.has(k));
}

/** `key` plus all of its transitive dependencies, in catalog order. */
export function withDependencies(keys: Iterable<FeatureKey>): FeatureKey[] {
  const out = new Set<FeatureKey>();
  const visit = (k: FeatureKey) => {
    if (out.has(k)) return;
    out.add(k);
    for (const d of FEATURE_CATALOG[k].dependsOn) visit(d);
  };
  for (const k of keys) visit(k);
  return FEATURE_KEYS.filter((k) => out.has(k));
}
