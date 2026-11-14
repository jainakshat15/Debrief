import 'server-only';
import {
  createJobRegistry,
  createScheduler,
  platformJobs,
  type JobDefinition,
  type ScheduleDefinition,
} from '@/lib/jobs';
import type { ModuleKey } from '@/lib/features/keys';
import { jobs as platformModuleJobs } from './_platform/jobs';
import { jobs as adminModuleJobs } from './_admin/jobs';
import { jobs as schedulingJobs } from './scheduling/jobs';
import { jobs as syllabusJobs } from './syllabus/jobs';
import { jobs as plannerJobs } from './planner/jobs';
import { jobs as recordingJobs } from './recording/jobs';
import { jobs as attendanceJobs } from './attendance/jobs';
import { jobs as summariesJobs } from './summaries/jobs';
import { jobs as classQaJobs } from './class_qa/jobs';
import { jobs as contentLibraryJobs } from './content_library/jobs';
import { jobs as aiContentJobs } from './ai_content/jobs';
import { jobs as quizzesJobs } from './quizzes/jobs';
import { jobs as difficultyJobs } from './difficulty/jobs';
import { jobs as assignmentsJobs } from './assignments/jobs';
import { jobs as messagingJobs } from './messaging/jobs';
import { jobs as notificationsJobs, schedules as notificationsSchedules } from './notifications/jobs';
import { jobs as dashboardJobs } from './dashboard/jobs';
import { jobs as studentInsightsJobs, schedules as studentInsightsSchedules } from './student_insights/jobs';
import { jobs as assistantJobs } from './assistant/jobs';
import { jobs as studentPortalJobs } from './student_portal/jobs';

/** Jobs per module. One import line per module (above) so later phases never conflict here. */
export const featureJobs: Readonly<Record<ModuleKey, readonly JobDefinition[]>> = {
  _platform: platformModuleJobs,
  _admin: adminModuleJobs,
  scheduling: schedulingJobs,
  syllabus: syllabusJobs,
  planner: plannerJobs,
  recording: recordingJobs,
  attendance: attendanceJobs,
  summaries: summariesJobs,
  class_qa: classQaJobs,
  content_library: contentLibraryJobs,
  ai_content: aiContentJobs,
  quizzes: quizzesJobs,
  difficulty: difficultyJobs,
  assignments: assignmentsJobs,
  messaging: messagingJobs,
  notifications: notificationsJobs,
  dashboard: dashboardJobs,
  student_insights: studentInsightsJobs,
  assistant: assistantJobs,
  student_portal: studentPortalJobs,
};

/** Every job the worker and the cron drain can run: platform jobs plus all module jobs. */
export const allJobs: readonly JobDefinition[] = [...platformJobs, ...Object.values(featureJobs).flat()];

export const jobRegistry = createJobRegistry(allJobs);

/**
 * Recurring jobs (`defineSchedule` in a module's `jobs.ts`, exported as `schedules`). Every schedule's job must also
 * be in `jobs`. The worker, the inline poller and /api/cron/jobs tick `jobScheduler` so the next run is always queued.
 */
export const featureSchedules: Readonly<Partial<Record<ModuleKey, readonly ScheduleDefinition[]>>> = {
  notifications: notificationsSchedules,
  student_insights: studentInsightsSchedules,
};

export const allSchedules: readonly ScheduleDefinition[] = Object.values(featureSchedules).flat();

export const jobScheduler = createScheduler(allSchedules, jobRegistry);
