import 'server-only';
import type { ModuleKey } from '@/lib/features/keys';
import type { FeatureSeed } from '@/lib/seed/types';
import { seed as platformModuleSeed } from './_platform/seed';
import { seed as adminModuleSeed } from './_admin/seed';
import { seed as schedulingSeed } from './scheduling/seed';
import { seed as syllabusSeed } from './syllabus/seed';
import { seed as plannerSeed } from './planner/seed';
import { seed as recordingSeed } from './recording/seed';
import { seed as attendanceSeed } from './attendance/seed';
import { seed as summariesSeed } from './summaries/seed';
import { seed as classQaSeed } from './class_qa/seed';
import { seed as contentLibrarySeed } from './content_library/seed';
import { seed as aiContentSeed } from './ai_content/seed';
import { seed as quizzesSeed } from './quizzes/seed';
import { seed as difficultySeed } from './difficulty/seed';
import { seed as assignmentsSeed } from './assignments/seed';
import { seed as messagingSeed } from './messaging/seed';
import { seed as notificationsSeed } from './notifications/seed';
import { seed as dashboardSeed } from './dashboard/seed';
import { seed as studentInsightsSeed } from './student_insights/seed';
import { seed as assistantSeed } from './assistant/seed';
import { seed as studentPortalSeed } from './student_portal/seed';

/** Module demo-data seeds in registry order (core first). Called by scripts/seed.ts. */
export const featureSeeds: readonly { module: ModuleKey; seed: FeatureSeed }[] = [
  { module: '_platform', seed: platformModuleSeed },
  { module: '_admin', seed: adminModuleSeed },
  { module: 'scheduling', seed: schedulingSeed },
  { module: 'syllabus', seed: syllabusSeed },
  { module: 'planner', seed: plannerSeed },
  { module: 'recording', seed: recordingSeed },
  { module: 'attendance', seed: attendanceSeed },
  { module: 'summaries', seed: summariesSeed },
  { module: 'class_qa', seed: classQaSeed },
  { module: 'content_library', seed: contentLibrarySeed },
  { module: 'ai_content', seed: aiContentSeed },
  { module: 'quizzes', seed: quizzesSeed },
  { module: 'difficulty', seed: difficultySeed },
  { module: 'assignments', seed: assignmentsSeed },
  { module: 'messaging', seed: messagingSeed },
  { module: 'notifications', seed: notificationsSeed },
  { module: 'dashboard', seed: dashboardSeed },
  { module: 'student_insights', seed: studentInsightsSeed },
  { module: 'assistant', seed: assistantSeed },
  { module: 'student_portal', seed: studentPortalSeed },
];
