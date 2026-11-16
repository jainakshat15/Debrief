import type { assignments } from '@/db/schema';
import type { FeatureKey } from '@/lib/features/keys';

type Difficulty = (typeof assignments.$inferSelect)['difficulty'];

/**
 * Strips optional-integration fields whose feature is off for the viewer (the teacher's own features, or the owning
 * teacher's student side): difficulty (`difficulty`) and syllabus topics (`syllabus`). The data stays and shows again
 * when the feature comes back.
 */
export function withVisibleIntegrations<A extends { difficulty: Difficulty; topicIds: string[] }>(
  a: A,
  features: ReadonlySet<FeatureKey>,
): A {
  return {
    ...a,
    difficulty: features.has('difficulty') ? a.difficulty : null,
    topicIds: features.has('syllabus') ? a.topicIds : [],
  };
}
