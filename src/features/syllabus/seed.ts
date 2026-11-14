import type { FeatureSeed } from '@/lib/seed/types';

/**
 * The syllabus demo data (DSA, Physics · Mechanics, English with chapters, topics and batch links) is created by the
 * core world in scripts/seed.ts because classes reference it; coverage follows from the seeded classes.
 */
export const seed: FeatureSeed = async ({ world, log }) => {
  const topics = world.subjects.reduce((n, s) => n + s.chapters.reduce((m, c) => m + c.topics.length, 0), 0);
  log(`${world.subjects.length} subjects with ${topics} topics (from the core world)`);
};
