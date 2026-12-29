import 'server-only';
import type { AssistantTool } from '@/lib/ai/tools';
import type { FeatureKey } from '@/lib/features/keys';
import { assistantTools as platformModuleTools } from './_platform/assistant';
import { assistantTools as adminModuleTools } from './_admin/assistant';
import { assistantTools as schedulingTools } from './scheduling/assistant';
import { assistantTools as syllabusTools } from './syllabus/assistant';
import { assistantTools as plannerTools } from './planner/assistant';
import { assistantTools as recordingTools } from './recording/assistant';
import { assistantTools as attendanceTools } from './attendance/assistant';
import { assistantTools as summariesTools } from './summaries/assistant';
import { assistantTools as classQaTools } from './class_qa/assistant';
import { assistantTools as contentLibraryTools } from './content_library/assistant';
import { assistantTools as aiContentTools } from './ai_content/assistant';
import { assistantTools as quizzesTools } from './quizzes/assistant';
import { assistantTools as difficultyTools } from './difficulty/assistant';
import { assistantTools as assignmentsTools } from './assignments/assistant';
import { assistantTools as messagingTools } from './messaging/assistant';
import { assistantTools as notificationsTools } from './notifications/assistant';
import { assistantTools as dashboardTools } from './dashboard/assistant';
import { assistantTools as studentInsightsTools } from './student_insights/assistant';
import { assistantTools as assistantTools } from './assistant/assistant';
import { assistantTools as studentPortalTools } from './student_portal/assistant';

/** Every assistant tool from every module. One import line per module (above). */
export const allAssistantTools: readonly AssistantTool[] = [
  ...platformModuleTools,
  ...adminModuleTools,
  ...schedulingTools,
  ...syllabusTools,
  ...plannerTools,
  ...recordingTools,
  ...attendanceTools,
  ...summariesTools,
  ...classQaTools,
  ...contentLibraryTools,
  ...aiContentTools,
  ...quizzesTools,
  ...difficultyTools,
  ...assignmentsTools,
  ...messagingTools,
  ...notificationsTools,
  ...dashboardTools,
  ...studentInsightsTools,
  ...assistantTools,
  ...studentPortalTools,
];

/** Tools to offer a teacher: only those whose feature is effective. */
export function assistantToolsFor(effective: ReadonlySet<FeatureKey>): AssistantTool[] {
  return allAssistantTools.filter((tool) => effective.has(tool.feature) && (tool.available?.() ?? true));
}
